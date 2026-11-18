/** Admin CRUD for articles, plus the moderation decision for ingested ones. */
import { Admin } from '@kapi/bonplan-contracts';
import { and, count, desc, eq, exists, ilike, isNull, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { isVisible } from '../../db/schema/content.ts';
import { audit } from '../../lib/audit.ts';
import { iso, isoOrNull } from '../../lib/dates.ts';
import { AppError } from '../../lib/errors.ts';
import { assertSiteAccess, currentUser } from '../../plugins/access.ts';
import { toAdminAsset } from '../../routes/admin/assets.ts';
import { assertPublicAssets, contentKit, likeEscape, publishWindow } from '../../services/content.ts';
import { loadAssets } from '../../services/public-content.ts';
import { articles, articleTranslations } from './schema.ts';
import { type ArticleRow, translationsOf, writeTranslations } from './service.ts';

const articleAdminRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage, events } = app.ctx;
  const tags = ['admin'];
  const anyAdmin = { access: { kind: 'admin' as const } };
  const kit = contentKit<ArticleRow>(app, {
    type: 'article',
    table: articles,
    sectionType: 'articles',
    moduleKey: 'articles',
  });

  async function hydrate(rows: ArticleRow[]) {
    const ids = rows.map((r) => r.id);
    if (!ids.length) return [];
    const [trs, pls, covers] = await Promise.all([
      translationsOf(app, ids),
      kit.placementsOf(ids),
      loadAssets(
        app,
        rows.map((r) => r.coverAssetId),
      ),
    ]);
    return rows.map((a) => {
      const cover = a.coverAssetId ? covers.get(a.coverAssetId) : undefined;
      return {
        id: a.id,
        status: a.status,
        publishAt: isoOrNull(a.publishAt),
        unpublishAt: isoOrNull(a.unpublishAt),
        source: a.source,
        sourceSiteId: a.sourceSiteId,
        externalId: a.externalId,
        author: a.author,
        coverAssetId: a.coverAssetId,
        cover: cover ? toAdminAsset(cover, storage) : null,
        translations: trs
          .filter((t) => t.articleId === a.id)
          .map((t) => ({
            locale: t.locale,
            title: t.title,
            slug: t.slug,
            excerpt: t.excerpt,
            bodyMd: t.bodyMd,
            bodyHtml: t.bodyHtml,
          })),
        placements: kit.toPlacements(pls, a.id),
        visible: isVisible(a),
        createdAt: iso(a.createdAt),
        updatedAt: iso(a.updatedAt),
      };
    });
  }

  const rowValues = (body: Admin.ArticleBody) => ({
    ...publishWindow(body),
    author: body.author,
    coverAssetId: body.coverAssetId,
  });
  const assertCover = (id: string | null) =>
    assertPublicAssets(app, id ? [id] : [], { path: 'body.coverAssetId', kind: 'image' });

  app.get(
    '/articles',
    {
      config: anyAdmin,
      schema: { tags, querystring: Admin.ContentListQuery, response: { 200: Admin.AdminArticleList } },
    },
    async (req) => {
      const { siteId, status, source, q, limit, offset } = req.query;
      const where: (SQL | undefined)[] = [isNull(articles.deletedAt), kit.scopeFilter(req)];
      if (siteId) {
        assertSiteAccess(req, siteId);
        where.push(kit.placedOnSites([siteId]));
      }
      if (status) where.push(eq(articles.status, status));
      if (source) where.push(eq(articles.source, source));
      if (q) {
        where.push(
          exists(
            db
              .select({ one: articleTranslations.locale })
              .from(articleTranslations)
              .where(
                and(eq(articleTranslations.articleId, articles.id), ilike(articleTranslations.title, likeEscape(q))),
              ),
          ),
        );
      }
      const cond = and(...where);
      const [rows, [total]] = await Promise.all([
        db.select().from(articles).where(cond).orderBy(desc(articles.updatedAt)).limit(limit).offset(offset),
        db.select({ n: count() }).from(articles).where(cond),
      ]);
      return { items: await hydrate(rows), total: total?.n ?? 0 };
    },
  );

  app.get(
    '/articles/:id',
    { config: anyAdmin, schema: { tags, params: Admin.IdParams, response: { 200: Admin.AdminArticle } } },
    async (req) => (await hydrate([await kit.getManageable(req, req.params.id)]))[0]!,
  );

  app.post(
    '/articles',
    { config: anyAdmin, schema: { tags, body: Admin.ArticleBody, response: { 200: Admin.AdminArticle } } },
    async (req) => {
      const user = currentUser(req);
      await assertCover(req.body.coverAssetId);
      const final = await kit.resolvePlacements(req, req.body.placements, []);
      const row = await db.transaction(async (tx) => {
        const [a] = await tx
          .insert(articles)
          .values({ ...rowValues(req.body), source: 'admin', createdByUserId: user.id })
          .returning();
        await writeTranslations(tx, a!.id, req.body.translations, false);
        await kit.replacePlacements(tx, a!.id, final);
        return a!;
      });
      await audit(db, req, {
        action: 'article.create',
        targetType: 'article',
        targetId: row.id,
        details: { status: row.status, sites: [...new Set(final.map((p) => p.siteId))] },
      });
      await events.onChange({
        type: 'article',
        id: row.id,
        before: null,
        after: row,
        sitesBefore: [],
        sitesAfter: final.map((p) => p.siteId),
      });
      return (await hydrate([row]))[0]!;
    },
  );

  app.put(
    '/articles/:id',
    {
      config: anyAdmin,
      schema: {
        tags,
        summary: 'Remplacer un article',
        params: Admin.IdParams,
        body: Admin.ArticleBody,
        response: { 200: Admin.AdminArticle },
      },
    },
    async (req) => {
      const before = await kit.getManageable(req, req.params.id);
      await assertCover(req.body.coverAssetId);
      const existing = await kit.placementsOf([before.id]);
      const final = await kit.resolvePlacements(req, req.body.placements, existing);
      const row = await db.transaction(async (tx) => {
        const [a] = await tx
          .update(articles)
          .set({ ...rowValues(req.body), updatedAt: new Date() })
          .where(eq(articles.id, before.id))
          .returning();
        await writeTranslations(tx, before.id, req.body.translations, true);
        await kit.replacePlacements(tx, before.id, final);
        return a!;
      });
      await audit(db, req, {
        action: 'article.update',
        targetType: 'article',
        targetId: row.id,
        details: { status: row.status, statusBefore: before.status, sites: [...new Set(final.map((p) => p.siteId))] },
      });
      await events.onChange({
        type: 'article',
        id: row.id,
        before,
        after: row,
        sitesBefore: existing.map((p) => p.siteId),
        sitesAfter: final.map((p) => p.siteId),
      });
      return (await hydrate([row]))[0]!;
    },
  );

  app.post(
    '/articles/:id/moderate',
    {
      config: anyAdmin,
      schema: {
        tags,
        summary: 'Modération : publier ou rejeter un article en relecture',
        params: Admin.IdParams,
        body: Admin.ModerateBody,
        response: { 200: Admin.AdminArticle },
      },
    },
    async (req) => {
      const before = await kit.getManageable(req, req.params.id);
      if (before.status !== 'in_review') {
        throw new AppError(409, 'conflict', { detail: "Cet article n'est pas en relecture." });
      }
      const approve = req.body.decision === 'approve';
      const [row] = await db
        .update(articles)
        .set(
          approve
            ? { status: 'published', publishAt: before.publishAt ?? new Date(), updatedAt: new Date() }
            : { status: 'archived', updatedAt: new Date() },
        )
        .where(eq(articles.id, before.id))
        .returning();
      await audit(db, req, {
        action: approve ? 'article.approve' : 'article.reject',
        targetType: 'article',
        targetId: before.id,
        siteId: before.sourceSiteId,
      });
      const sites = (await kit.placementsOf([before.id])).map((p) => p.siteId);
      await events.onChange({
        type: 'article',
        id: before.id,
        before,
        after: row!,
        sitesBefore: sites,
        sitesAfter: sites,
      });
      return (await hydrate([row!]))[0]!;
    },
  );

  app.delete(
    '/articles/:id',
    {
      config: anyAdmin,
      schema: {
        tags,
        summary: 'Supprimer (logiquement) un article',
        params: Admin.IdParams,
        response: { 200: Admin.Ok },
      },
    },
    async (req) => {
      const before = await kit.getManageable(req, req.params.id);
      const existing = await kit.placementsOf([before.id]);
      kit.assertCanDelete(req, existing);
      const [row] = await db
        .update(articles)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(eq(articles.id, before.id))
        .returning();
      await audit(db, req, { action: 'article.delete', targetType: 'article', targetId: before.id });
      const sites = existing.map((p) => p.siteId);
      await events.onChange({
        type: 'article',
        id: before.id,
        before,
        after: row ?? null,
        sitesBefore: sites,
        sitesAfter: sites,
      });
      return { ok: true as const };
    },
  );
};

export default articleAdminRoutes;
