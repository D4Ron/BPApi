/**
 * Admin CRUD for promotions.
 * Scope rules: super admins manage everything. An editor manages a promotion placed on one of
 * their sites (or one they created and have not placed yet), and can only add or remove
 * placements on their own sites; placements on other sites are kept as they are.
 */
import { Admin } from '@kapi/bonplan-contracts';
import { and, count, desc, eq, exists, ilike, inArray, isNull, or, type SQL } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { isVisible } from '../../db/schema/content.ts';
import { assets, contentPlacements, sections } from '../../db/schema/core.ts';
import { audit } from '../../lib/audit.ts';
import { dateOrNull, iso, isoOrNull } from '../../lib/dates.ts';
import { AppError, forbidden, notFound } from '../../lib/errors.ts';
import { renderMarkdown } from '../../lib/markdown.ts';
import { slugify } from '../../lib/slug.ts';
import { assertSiteAccess, currentUser } from '../../plugins/access.ts';
import { toAdminAsset } from '../../routes/admin/assets.ts';
import { promotions, promotionTranslations } from './schema.ts';

type PromotionRow = typeof promotions.$inferSelect;
type Placement = Admin.Placement;
type PromotionBody = Admin.PromotionBody;

const promotionAdminRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage, modules, events } = app.ctx;
  const tags = ['admin'];
  const anyAdmin = { access: { kind: 'admin' as const } };

  const placedOnSites = (siteIds: string[]) =>
    exists(
      db
        .select({ one: contentPlacements.id })
        .from(contentPlacements)
        .where(
          and(
            eq(contentPlacements.contentType, 'promotion'),
            eq(contentPlacements.contentId, promotions.id),
            inArray(contentPlacements.siteId, siteIds),
          ),
        ),
    );

  /** SQL restricting promotions to what the current user may manage. */
  function scopeFilter(req: FastifyRequest): SQL | undefined {
    const user = currentUser(req);
    if (user.role === 'super_admin') return undefined;
    return or(placedOnSites(user.siteIds), eq(promotions.createdByUserId, user.id));
  }

  async function placementsOf(ids: string[]) {
    if (!ids.length) return [];
    return db
      .select()
      .from(contentPlacements)
      .where(and(eq(contentPlacements.contentType, 'promotion'), inArray(contentPlacements.contentId, ids)));
  }

  async function hydrate(rows: PromotionRow[]) {
    const ids = rows.map((r) => r.id);
    if (!ids.length) return [];
    const [trs, pls] = await Promise.all([
      db.select().from(promotionTranslations).where(inArray(promotionTranslations.promotionId, ids)),
      placementsOf(ids),
    ]);
    const imageIds = rows.map((r) => r.imageAssetId).filter((x): x is string => !!x);
    const imgs = imageIds.length ? await db.select().from(assets).where(inArray(assets.id, imageIds)) : [];
    return rows.map((p) => {
      const img = imgs.find((a) => a.id === p.imageAssetId);
      return {
        id: p.id,
        status: p.status,
        publishAt: isoOrNull(p.publishAt),
        unpublishAt: isoOrNull(p.unpublishAt),
        source: p.source,
        kind: p.kind,
        icon: p.icon,
        featured: p.featured,
        ctaUrl: p.ctaUrl,
        imageAssetId: p.imageAssetId,
        image: img ? toAdminAsset(img, storage) : null,
        translations: trs
          .filter((t) => t.promotionId === p.id)
          .map((t) => ({
            locale: t.locale,
            title: t.title,
            slug: t.slug,
            excerpt: t.excerpt,
            bodyMd: t.bodyMd,
            bodyHtml: t.bodyHtml,
            ctaLabel: t.ctaLabel,
            badge: t.badge,
          })),
        placements: pls
          .filter((pl) => pl.contentId === p.id)
          .map((pl) => ({ siteId: pl.siteId, sectionId: pl.sectionId, position: pl.position, pinned: pl.pinned })),
        visible: isVisible(p),
        createdAt: iso(p.createdAt),
        updatedAt: iso(p.updatedAt),
      };
    });
  }

  async function getManageable(req: FastifyRequest, id: string): Promise<PromotionRow> {
    const [row] = await db
      .select()
      .from(promotions)
      .where(and(eq(promotions.id, id), isNull(promotions.deletedAt)));
    if (!row) throw notFound();
    const user = currentUser(req);
    if (user.role === 'super_admin') return row;
    const pls = await placementsOf([id]);
    const mine =
      pls.some((p) => user.siteIds.includes(p.siteId)) || (pls.length === 0 && row.createdByUserId === user.id);
    if (!mine) throw notFound(); // do not reveal other sites' content
    return row;
  }

  /** Final placement set, after editor scoping and validation of every new placement. */
  async function resolvePlacements(
    req: FastifyRequest,
    requested: Placement[],
    existing: Placement[],
  ): Promise<Placement[]> {
    const user = currentUser(req);
    const editable = (siteId: string) => user.role === 'super_admin' || user.siteIds.includes(siteId);
    for (const p of requested) if (!editable(p.siteId)) throw forbidden();
    const kept = existing.filter((p) => !editable(p.siteId));
    const bySection = new Map<string, Placement>();
    for (const p of [...kept, ...requested]) bySection.set(p.sectionId, p);
    const final = [...bySection.values()];

    const fresh = final.filter((p) => !existing.some((e) => e.sectionId === p.sectionId && e.siteId === p.siteId));
    if (fresh.length) {
      const secs = await db
        .select()
        .from(sections)
        .where(
          inArray(
            sections.id,
            fresh.map((p) => p.sectionId),
          ),
        );
      for (const p of fresh) {
        const s = secs.find((x) => x.id === p.sectionId);
        if (!s || s.siteId !== p.siteId || s.type !== 'promotions') {
          throw new AppError(422, 'invalid_placement', {
            detail: 'La section doit appartenir au site et être de type « promotions ».',
          });
        }
        if (!(await modules.isEnabled(p.siteId, 'promotions'))) throw new AppError(422, 'module_disabled');
      }
    }
    return final;
  }

  async function assertImage(id: string | null) {
    if (!id) return;
    const [a] = await db.select().from(assets).where(eq(assets.id, id));
    if (!a || a.deletedAt || a.bucket !== 'public' || !a.mime.startsWith('image/')) {
      throw new AppError(422, 'validation_failed', {
        errors: [{ path: 'body.imageAssetId', message: 'image introuvable' }],
      });
    }
  }

  function rowValues(body: PromotionBody) {
    const publishAt = dateOrNull(body.publishAt) ?? (body.status === 'published' ? new Date() : null);
    return {
      status: body.status,
      publishAt,
      unpublishAt: dateOrNull(body.unpublishAt),
      kind: body.kind,
      icon: body.icon,
      featured: body.featured,
      ctaUrl: body.ctaUrl,
      imageAssetId: body.imageAssetId,
    };
  }

  const translationRows = (promotionId: string, body: PromotionBody) =>
    body.translations.map((t) => ({
      promotionId,
      locale: t.locale,
      title: t.title,
      slug: t.slug ?? slugify(t.title),
      excerpt: t.excerpt,
      bodyMd: t.bodyMd,
      bodyHtml: renderMarkdown(t.bodyMd),
      ctaLabel: t.ctaLabel,
      badge: t.badge,
    }));

  const placementRows = (promotionId: string, final: Placement[]) =>
    final.map((p) => ({ contentType: 'promotion' as const, contentId: promotionId, ...p }));

  app.get(
    '/promotions',
    {
      config: anyAdmin,
      schema: { tags, querystring: Admin.PromotionListQuery, response: { 200: Admin.AdminPromotionList } },
    },
    async (req) => {
      const { siteId, status, q, limit, offset } = req.query;
      const where: (SQL | undefined)[] = [isNull(promotions.deletedAt), scopeFilter(req)];
      if (siteId) {
        assertSiteAccess(req, siteId);
        where.push(placedOnSites([siteId]));
      }
      if (status) where.push(eq(promotions.status, status));
      if (q) {
        where.push(
          exists(
            db
              .select({ one: promotionTranslations.locale })
              .from(promotionTranslations)
              .where(
                and(
                  eq(promotionTranslations.promotionId, promotions.id),
                  ilike(promotionTranslations.title, `%${q.replace(/[%_\\]/g, '\\$&')}%`),
                ),
              ),
          ),
        );
      }
      const cond = and(...where);
      const [rows, [total]] = await Promise.all([
        db.select().from(promotions).where(cond).orderBy(desc(promotions.updatedAt)).limit(limit).offset(offset),
        db.select({ n: count() }).from(promotions).where(cond),
      ]);
      return { items: await hydrate(rows), total: total?.n ?? 0 };
    },
  );

  app.get(
    '/promotions/:id',
    { config: anyAdmin, schema: { tags, params: Admin.IdParams, response: { 200: Admin.AdminPromotion } } },
    async (req) => (await hydrate([await getManageable(req, req.params.id)]))[0]!,
  );

  app.post(
    '/promotions',
    { config: anyAdmin, schema: { tags, body: Admin.PromotionBody, response: { 200: Admin.AdminPromotion } } },
    async (req) => {
      const user = currentUser(req);
      await assertImage(req.body.imageAssetId);
      const final = await resolvePlacements(req, req.body.placements, []);
      const row = await db.transaction(async (tx) => {
        const [p] = await tx
          .insert(promotions)
          .values({ ...rowValues(req.body), source: 'admin', createdByUserId: user.id })
          .returning();
        await tx.insert(promotionTranslations).values(translationRows(p!.id, req.body));
        if (final.length) await tx.insert(contentPlacements).values(placementRows(p!.id, final));
        return p!;
      });
      await audit(db, req, {
        action: 'promotion.create',
        targetType: 'promotion',
        targetId: row.id,
        details: { status: row.status, sites: [...new Set(final.map((p) => p.siteId))] },
      });
      await events.onChange({
        type: 'promotion',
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
    '/promotions/:id',
    {
      config: anyAdmin,
      schema: {
        tags,
        summary: 'Remplacer une promotion',
        params: Admin.IdParams,
        body: Admin.PromotionBody,
        response: { 200: Admin.AdminPromotion },
      },
    },
    async (req) => {
      const before = await getManageable(req, req.params.id);
      await assertImage(req.body.imageAssetId);
      const existing = await placementsOf([before.id]);
      const final = await resolvePlacements(req, req.body.placements, existing);
      const row = await db.transaction(async (tx) => {
        const [p] = await tx
          .update(promotions)
          .set({ ...rowValues(req.body), updatedAt: new Date() })
          .where(eq(promotions.id, before.id))
          .returning();
        await tx.delete(promotionTranslations).where(eq(promotionTranslations.promotionId, before.id));
        await tx.insert(promotionTranslations).values(translationRows(before.id, req.body));
        await tx
          .delete(contentPlacements)
          .where(and(eq(contentPlacements.contentType, 'promotion'), eq(contentPlacements.contentId, before.id)));
        if (final.length) await tx.insert(contentPlacements).values(placementRows(before.id, final));
        return p!;
      });
      await audit(db, req, {
        action: 'promotion.update',
        targetType: 'promotion',
        targetId: row.id,
        details: { status: row.status, statusBefore: before.status, sites: [...new Set(final.map((p) => p.siteId))] },
      });
      await events.onChange({
        type: 'promotion',
        id: row.id,
        before,
        after: row,
        sitesBefore: existing.map((p) => p.siteId),
        sitesAfter: final.map((p) => p.siteId),
      });
      return (await hydrate([row]))[0]!;
    },
  );

  app.delete(
    '/promotions/:id',
    {
      config: anyAdmin,
      schema: {
        tags,
        summary: 'Supprimer (logiquement) une promotion',
        params: Admin.IdParams,
        response: { 200: Admin.Ok },
      },
    },
    async (req) => {
      const before = await getManageable(req, req.params.id);
      const user = currentUser(req);
      const existing = await placementsOf([before.id]);
      if (user.role !== 'super_admin' && existing.some((p) => !user.siteIds.includes(p.siteId))) {
        throw new AppError(403, 'forbidden', {
          detail: 'Cette promotion est aussi publiée sur des sites hors de votre périmètre.',
        });
      }
      const [row] = await db
        .update(promotions)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(eq(promotions.id, before.id))
        .returning();
      await audit(db, req, { action: 'promotion.delete', targetType: 'promotion', targetId: before.id });
      const sites = existing.map((p) => p.siteId);
      await events.onChange({
        type: 'promotion',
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

export default promotionAdminRoutes;
