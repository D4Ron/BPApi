/**
 * Ingestion API (CLAUDE.md §5): a site or group company pushes articles with a secret key.
 * Server to server only. Ingested articles go to the moderation queue unless the site
 * auto-publishes, and are placed only on the key's own site (the central team can extend that).
 * Remote URLs are never fetched (SSRF): images are uploaded first, then referenced by id.
 */
import { Ingest } from '@kapi/bonplan-contracts';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { isVisible } from '../../db/schema/content.ts';
import { apiKeys, assets, contentPlacements, sections } from '../../db/schema/core.ts';
import { audit } from '../../lib/audit.ts';
import { dateOrNull, iso } from '../../lib/dates.ts';
import { AppError, notFound } from '../../lib/errors.ts';
import { processUpload, safeOriginalName } from '../../lib/uploads.ts';
import { articles, articleTranslations } from '../../modules/articles/schema.ts';
import { type ArticleRow, writeTranslations } from '../../modules/articles/service.ts';

const ingestRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage, config, events } = app.ctx;
  const tags = ['ingest'];
  const security = [{ secretKey: [] }];
  // Per key, not per IP: partners may share egress addresses.
  const rateLimit = {
    max: 60,
    timeWindow: '1 minute',
    keyGenerator: (req: FastifyRequest) => `ingest:${req.headers.authorization ?? req.ip}`,
  };
  const articlesAccess = {
    access: { kind: 'ingest' as const, scope: 'articles:write' as const, module: 'articles' },
    rateLimit,
  };

  const keyOf = (req: FastifyRequest) => {
    if (req.actor?.kind !== 'key') throw new AppError(401, 'invalid_key');
    return req.actor.key;
  };

  async function findByExternalId(siteId: string, externalId: string) {
    const [row] = await db
      .select()
      .from(articles)
      .where(and(eq(articles.sourceSiteId, siteId), eq(articles.externalId, externalId), isNull(articles.deletedAt)));
    return row ?? null;
  }

  async function status(row: ArticleRow) {
    const trs = await db
      .select({ locale: articleTranslations.locale, slug: articleTranslations.slug })
      .from(articleTranslations)
      .where(eq(articleTranslations.articleId, row.id));
    return {
      id: row.id,
      externalId: row.externalId ?? '',
      status: row.status,
      visible: isVisible(row),
      slugs: Object.fromEntries(trs.map((t) => [t.locale, t.slug])),
      updatedAt: iso(row.updatedAt),
    };
  }

  /** A cover must be a clean image uploaded by one of this site's keys. */
  async function assertCover(siteId: string, id: string | null) {
    if (!id) return;
    const [a] = await db
      .select({ asset: assets, keySite: apiKeys.siteId })
      .from(assets)
      .leftJoin(apiKeys, eq(apiKeys.id, assets.uploadedByKeyId))
      .where(eq(assets.id, id));
    const ok =
      a &&
      a.keySite === siteId &&
      !a.asset.deletedAt &&
      a.asset.mime.startsWith('image/') &&
      ['clean', 'skipped'].includes(a.asset.scanStatus);
    if (!ok) {
      throw new AppError(422, 'validation_failed', {
        errors: [{ path: 'body.coverAssetId', message: 'image introuvable' }],
      });
    }
  }

  const ingestStatus = (autoPublish: boolean) => (autoPublish ? ('published' as const) : ('in_review' as const));

  app.post(
    '/assets',
    {
      config: { access: { kind: 'ingest', scope: 'assets:write' }, rateLimit },
      schema: {
        tags,
        security,
        summary: 'Téléverser une image (multipart, champ « file »), analysée par l’antivirus puis réencodée',
        consumes: ['multipart/form-data'],
        response: { 201: Ingest.IngestAsset },
      },
    },
    async (req, reply) => {
      const key = keyOf(req);
      if (!req.isMultipart()) throw new AppError(415, 'unsupported_media_type');
      const file = await req.file();
      if (file?.fieldname !== 'file') {
        throw new AppError(400, 'validation_failed', { errors: [{ path: 'body.file', message: 'fichier requis' }] });
      }
      const buf = await file.toBuffer();

      // Scan the bytes as received, before anything decodes them.
      let scanStatus: 'clean' | 'skipped' = 'skipped';
      if (app.ctx.av) {
        let result: Awaited<ReturnType<NonNullable<typeof app.ctx.av>['scan']>>;
        try {
          result = await app.ctx.av.scan(buf);
        } catch (err) {
          req.log.error({ err }, 'clamav scan failed');
          throw new AppError(503, 'av_unavailable');
        }
        if (result.infected) {
          await audit(db, req, {
            action: 'asset.rejected_infected',
            targetType: 'asset',
            siteId: key.siteId,
            details: { signature: result.signature, size: buf.length },
          });
          throw new AppError(422, 'infected_file');
        }
        scanStatus = 'clean';
      } else {
        req.log.warn('CLAMAV_HOST not set: ingested upload stored without an antivirus scan (dev only)');
      }

      const originalName = safeOriginalName(file.filename);
      const out = await processUpload(
        buf,
        originalName,
        { imageBytes: config.UPLOAD_MAX_IMAGE_MB * 1024 * 1024, documentBytes: 0 },
        ['image'], // ingestion accepts images only
      );
      for (const v of out.variants) await storage.put('public', v.key, v.body, `image/${v.format}`);
      const [row] = await db
        .insert(assets)
        .values({
          bucket: 'public',
          key: out.main.key,
          originalName,
          mime: out.mime,
          size: out.size,
          sha256: out.sha256,
          width: out.width,
          height: out.height,
          placeholder: out.placeholder,
          variants: out.variants.map(({ body: _b, ...v }) => v),
          scanStatus,
          uploadedByKeyId: key.id,
        })
        .returning();
      await audit(db, req, { action: 'asset.ingest', targetType: 'asset', targetId: row!.id, siteId: key.siteId });
      return reply.code(201).send({
        id: row!.id,
        mime: row!.mime,
        size: row!.size,
        width: row!.width,
        height: row!.height,
        scanStatus: row!.scanStatus,
      });
    },
  );

  app.post(
    '/articles',
    {
      config: articlesAccess,
      schema: {
        tags,
        security,
        summary: 'Créer un article (idempotent sur externalId ou Idempotency-Key)',
        body: Ingest.IngestArticleBody,
        response: { 200: Ingest.IngestArticleStatus, 201: Ingest.IngestArticleStatus },
      },
    },
    async (req, reply) => {
      const key = keyOf(req);
      const site = req.publicSite!;
      const header = req.headers['idempotency-key'];
      const externalId = req.body.externalId ?? (typeof header === 'string' ? header : undefined);
      const parsedId = Ingest.ExternalId.safeParse(externalId);
      if (!parsedId.success) {
        throw new AppError(400, 'validation_failed', {
          errors: [{ path: 'body.externalId', message: 'externalId ou en-tête Idempotency-Key requis' }],
        });
      }
      const existing = await findByExternalId(site.id, parsedId.data);
      if (existing) return reply.code(200).send(await status(existing)); // replay: no second article

      const [section] = await db
        .select()
        .from(sections)
        .where(and(eq(sections.siteId, site.id), eq(sections.type, 'articles'), eq(sections.visible, true)))
        .orderBy(asc(sections.position))
        .limit(1);
      if (!section) {
        throw new AppError(422, 'invalid_placement', { detail: "Ce site n'a pas de section « articles » visible." });
      }
      await assertCover(site.id, req.body.coverAssetId);

      const st = ingestStatus(site.autoPublishIngested);
      const publishAt = dateOrNull(req.body.publishAt) ?? (st === 'published' ? new Date() : null);
      const row = await db.transaction(async (tx) => {
        const [a] = await tx
          .insert(articles)
          .values({
            status: st,
            publishAt,
            source: 'ingest',
            sourceSiteId: site.id,
            externalId: parsedId.data,
            createdByKeyId: key.id,
            author: req.body.author,
            coverAssetId: req.body.coverAssetId,
          })
          .returning();
        await writeTranslations(tx, a!.id, req.body.translations, false);
        await tx
          .insert(contentPlacements)
          .values({ contentType: 'article', contentId: a!.id, siteId: site.id, sectionId: section.id });
        return a!;
      });
      await audit(db, req, {
        action: 'article.ingest',
        targetType: 'article',
        targetId: row.id,
        siteId: site.id,
        details: { externalId: row.externalId, status: row.status },
      });
      await events.onChange({
        type: 'article',
        id: row.id,
        before: null,
        after: row,
        sitesBefore: [],
        sitesAfter: [site.id],
      });
      return reply.code(201).send(await status(row));
    },
  );

  app.put(
    '/articles/:externalId',
    {
      config: articlesAccess,
      schema: {
        tags,
        security,
        summary: 'Remplacer un article ingéré (repasse en relecture sauf publication automatique)',
        params: Ingest.ExternalIdParams,
        body: Ingest.IngestArticleUpdateBody,
        response: { 200: Ingest.IngestArticleStatus },
      },
    },
    async (req) => {
      const site = req.publicSite!;
      const before = await findByExternalId(site.id, req.params.externalId);
      if (!before) throw notFound();
      await assertCover(site.id, req.body.coverAssetId);
      // Changed text is moderated again before it is shown, unless the site auto-publishes.
      const st = ingestStatus(site.autoPublishIngested);
      const publishAt =
        dateOrNull(req.body.publishAt) ?? (st === 'published' ? (before.publishAt ?? new Date()) : null);
      const row = await db.transaction(async (tx) => {
        const [a] = await tx
          .update(articles)
          .set({
            status: st,
            publishAt,
            author: req.body.author,
            coverAssetId: req.body.coverAssetId,
            updatedAt: new Date(),
          })
          .where(eq(articles.id, before.id))
          .returning();
        await writeTranslations(tx, before.id, req.body.translations, true);
        return a!;
      });
      await audit(db, req, {
        action: 'article.ingest_update',
        targetType: 'article',
        targetId: row.id,
        siteId: site.id,
        details: { externalId: row.externalId, status: row.status, statusBefore: before.status },
      });
      const sites = await events.placedSiteIds('article', row.id);
      await events.onChange({ type: 'article', id: row.id, before, after: row, sitesBefore: sites, sitesAfter: sites });
      return status(row);
    },
  );

  app.get(
    '/articles/:externalId',
    {
      config: articlesAccess,
      schema: {
        tags,
        security,
        summary: 'Statut d’un article ingéré (in_review, published…)',
        params: Ingest.ExternalIdParams,
        response: { 200: Ingest.IngestArticleStatus },
      },
    },
    async (req) => {
      const row = await findByExternalId(req.publicSite!.id, req.params.externalId);
      if (!row) throw notFound();
      return status(row);
    },
  );

  app.delete(
    '/articles/:externalId',
    {
      config: articlesAccess,
      schema: {
        tags,
        security,
        summary: 'Archiver un article ingéré',
        params: Ingest.ExternalIdParams,
        response: { 200: Ingest.IngestArticleStatus },
      },
    },
    async (req) => {
      const site = req.publicSite!;
      const before = await findByExternalId(site.id, req.params.externalId);
      if (!before) throw notFound();
      const [row] = await db
        .update(articles)
        .set({ status: 'archived', updatedAt: new Date() })
        .where(eq(articles.id, before.id))
        .returning();
      await audit(db, req, {
        action: 'article.ingest_archive',
        targetType: 'article',
        targetId: before.id,
        siteId: site.id,
        details: { externalId: before.externalId },
      });
      const sites = await events.placedSiteIds('article', before.id);
      await events.onChange({
        type: 'article',
        id: before.id,
        before,
        after: row!,
        sitesBefore: sites,
        sitesAfter: sites,
      });
      return status(row!);
    },
  );
};

export default ingestRoutes;
