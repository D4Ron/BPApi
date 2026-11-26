/** Admin CRUD for promotions. Scope and placement rules live in services/content.ts. */
import { Admin } from '@kapi/bonplan-contracts';
import { and, count, desc, eq, exists, ilike, inArray, isNull, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { isVisible } from '../../db/schema/content.ts';
import { assets } from '../../db/schema/core.ts';
import { audit } from '../../lib/audit.ts';
import { iso, isoOrNull } from '../../lib/dates.ts';
import { renderMarkdown } from '../../lib/markdown.ts';
import { slugify } from '../../lib/slug.ts';
import { assertSiteAccess, currentUser } from '../../plugins/access.ts';
import { toAdminAsset } from '../../routes/admin/assets.ts';
import { assertPublicAssets, contentKit, likeEscape, publishWindow } from '../../services/content.ts';
import { promotions, promotionTranslations } from './schema.ts';

type PromotionRow = typeof promotions.$inferSelect;
type PromotionBody = Admin.PromotionBody;

const promotionAdminRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage, events } = app.ctx;
  const tags = ['admin'];
  const anyAdmin = { access: { kind: 'admin' as const } };
  const kit = contentKit<PromotionRow>(app, {
    type: 'promotion',
    table: promotions,
    sectionType: 'promotions',
    moduleKey: 'promotions',
  });

  async function hydrate(rows: PromotionRow[]) {
    const ids = rows.map((r) => r.id);
    if (!ids.length) return [];
    const [trs, pls] = await Promise.all([
      db.select().from(promotionTranslations).where(inArray(promotionTranslations.promotionId, ids)),
      kit.placementsOf(ids),
    ]);
    const imageIds = [...rows.map((r) => r.imageAssetId), ...trs.map((t) => t.imageAssetId)].filter(
      (x): x is string => !!x,
    );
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
            imageAssetId: t.imageAssetId,
            image: (() => {
              const a = imgs.find((x) => x.id === t.imageAssetId);
              return a ? toAdminAsset(a, storage) : null;
            })(),
          })),
        placements: kit.toPlacements(pls, p.id),
        visible: isVisible(p),
        createdAt: iso(p.createdAt),
        updatedAt: iso(p.updatedAt),
      };
    });
  }

  const rowValues = (body: PromotionBody) => ({
    ...publishWindow(body),
    kind: body.kind,
    icon: body.icon,
    featured: body.featured,
    ctaUrl: body.ctaUrl,
    imageAssetId: body.imageAssetId,
  });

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
      imageAssetId: t.imageAssetId,
    }));

  /** The promotion's image and each language's own image must be public images. */
  async function assertImages(body: PromotionBody) {
    await assertPublicAssets(app, body.imageAssetId ? [body.imageAssetId] : [], {
      path: 'body.imageAssetId',
      kind: 'image',
    });
    for (const [i, t] of body.translations.entries()) {
      if (t.imageAssetId) {
        await assertPublicAssets(app, [t.imageAssetId], { path: `body.translations.${i}.imageAssetId`, kind: 'image' });
      }
    }
  }

  app.get(
    '/promotions',
    {
      config: anyAdmin,
      schema: { tags, querystring: Admin.PromotionListQuery, response: { 200: Admin.AdminPromotionList } },
    },
    async (req) => {
      const { siteId, status, q, limit, offset } = req.query;
      const where: (SQL | undefined)[] = [isNull(promotions.deletedAt), kit.scopeFilter(req)];
      if (siteId) {
        assertSiteAccess(req, siteId);
        where.push(kit.placedOnSites([siteId]));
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
                  ilike(promotionTranslations.title, likeEscape(q)),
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
    async (req) => (await hydrate([await kit.getManageable(req, req.params.id)]))[0]!,
  );

  app.post(
    '/promotions',
    { config: anyAdmin, schema: { tags, body: Admin.PromotionBody, response: { 200: Admin.AdminPromotion } } },
    async (req) => {
      const user = currentUser(req);
      await assertImages(req.body);
      const final = await kit.resolvePlacements(req, req.body.placements, []);
      const row = await db.transaction(async (tx) => {
        const [p] = await tx
          .insert(promotions)
          .values({ ...rowValues(req.body), source: 'admin', createdByUserId: user.id })
          .returning();
        await tx.insert(promotionTranslations).values(translationRows(p!.id, req.body));
        await kit.replacePlacements(tx, p!.id, final);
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
      const before = await kit.getManageable(req, req.params.id);
      await assertImages(req.body);
      const existing = await kit.placementsOf([before.id]);
      const final = await kit.resolvePlacements(req, req.body.placements, existing);
      const row = await db.transaction(async (tx) => {
        const [p] = await tx
          .update(promotions)
          .set({ ...rowValues(req.body), updatedAt: new Date() })
          .where(eq(promotions.id, before.id))
          .returning();
        await tx.delete(promotionTranslations).where(eq(promotionTranslations.promotionId, before.id));
        await tx.insert(promotionTranslations).values(translationRows(before.id, req.body));
        await kit.replacePlacements(tx, before.id, final);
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
      const before = await kit.getManageable(req, req.params.id);
      const existing = await kit.placementsOf([before.id]);
      kit.assertCanDelete(req, existing);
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
