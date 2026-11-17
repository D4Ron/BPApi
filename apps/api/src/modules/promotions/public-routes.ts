import { Pub } from '@kapi/bonplan-contracts';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { visibleNow } from '../../db/schema/content.ts';
import { assets, contentPlacements, sections } from '../../db/schema/core.ts';
import { iso, isoOrNull } from '../../lib/dates.ts';
import { AppError } from '../../lib/errors.ts';
import { applyPublicCache } from '../../lib/http-cache.ts';
import { resolveLocale } from '../../lib/locale.ts';
import { promotions, promotionTranslations } from './schema.ts';

/** Opaque cursor; today an offset, so the encoding can change without breaking clients. */
const encodeCursor = (offset: number) => Buffer.from(`o:${offset}`).toString('base64url');
function decodeCursor(c: string | undefined): number {
  if (!c) return 0;
  const m = /^o:(\d{1,6})$/.exec(Buffer.from(c, 'base64url').toString());
  if (!m) throw new AppError(400, 'bad_request', { detail: 'Curseur invalide.' });
  return Number(m[1]);
}

const promotionPublicRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage, modules } = app.ctx;

  app.get(
    '/promotions',
    {
      config: { access: { kind: 'public', module: 'promotions' }, rateLimit: { max: 120, timeWindow: '1 minute' } },
      schema: {
        tags: ['public'],
        summary: 'Promotions visibles du site',
        security: [{ publishableKey: [] }],
        params: Pub.SiteParams,
        querystring: Pub.PromotionListQuery,
        response: { 200: Pub.PublicPromotionList },
      },
    },
    async (req, reply) => {
      const site = req.publicSite!;
      const locale = resolveLocale(site, req.query.locale);
      const settings = (await modules.forSite(site.id)).get('promotions')?.settings as { maxPerPage: number };
      const limit = Math.min(req.query.limit, settings.maxPerPage);
      const offset = decodeCursor(req.query.cursor);

      const filters = [
        eq(contentPlacements.siteId, site.id),
        eq(contentPlacements.contentType, 'promotion'),
        eq(sections.type, 'promotions'),
        eq(sections.visible, true),
        visibleNow(promotions),
      ];
      if (req.query.section) filters.push(eq(sections.slug, req.query.section));

      // One row per promotion even if placed in two sections of this site (best placement wins).
      const placed = db
        .selectDistinctOn([promotions.id], {
          id: promotions.id,
          pinned: contentPlacements.pinned,
          position: contentPlacements.position,
          section: sections.slug,
          publishAt: promotions.publishAt,
        })
        .from(contentPlacements)
        .innerJoin(promotions, eq(promotions.id, contentPlacements.contentId))
        .innerJoin(sections, eq(sections.id, contentPlacements.sectionId))
        .where(and(...filters))
        .orderBy(promotions.id, desc(contentPlacements.pinned), asc(contentPlacements.position))
        .as('placed');

      const page = await db
        .select()
        .from(placed)
        .orderBy(desc(placed.pinned), asc(placed.position), sql`${placed.publishAt} DESC NULLS LAST`, asc(placed.id))
        .limit(limit + 1)
        .offset(offset);
      const hasMore = page.length > limit;
      const rows = page.slice(0, limit);
      const ids = rows.map((r) => r.id);

      const [items, trs] = ids.length
        ? await Promise.all([
            db.select().from(promotions).where(inArray(promotions.id, ids)),
            db
              .select()
              .from(promotionTranslations)
              .where(
                and(
                  inArray(promotionTranslations.promotionId, ids),
                  inArray(promotionTranslations.locale, [...new Set([locale, site.defaultLocale])]),
                ),
              ),
          ])
        : [[], []];
      const imageIds = items.map((p) => p.imageAssetId).filter((x): x is string => !!x);
      const imgs = imageIds.length ? await db.select().from(assets).where(inArray(assets.id, imageIds)) : [];

      const out = rows.flatMap((r) => {
        const p = items.find((x) => x.id === r.id);
        const t =
          trs.find((x) => x.promotionId === r.id && x.locale === locale) ??
          trs.find((x) => x.promotionId === r.id && x.locale === site.defaultLocale);
        if (!p || !t) return []; // no text in this site's languages: not shown
        const img = p.imageAssetId ? imgs.find((a) => a.id === p.imageAssetId && !a.deletedAt) : undefined;
        return [
          {
            id: p.id,
            kind: p.kind,
            locale: t.locale,
            title: t.title,
            slug: t.slug,
            excerpt: t.excerpt,
            bodyMd: t.bodyMd,
            bodyHtml: t.bodyHtml,
            ctaLabel: t.ctaLabel,
            ctaUrl: p.ctaUrl,
            badge: t.badge,
            icon: p.icon,
            featured: p.featured,
            image: img
              ? {
                  url: storage.publicUrl(img.key),
                  width: img.width,
                  height: img.height,
                  placeholder: img.placeholder,
                  variants: img.variants.map((v) => ({
                    format: v.format,
                    width: v.width,
                    height: v.height,
                    url: storage.publicUrl(v.key),
                  })),
                }
              : null,
            section: r.section,
            pinned: r.pinned,
            position: r.position,
            publishAt: iso(p.publishAt!),
            unpublishAt: isoOrNull(p.unpublishAt),
            updatedAt: iso(p.updatedAt),
          },
        ];
      });

      const payload = { locale, items: out, nextCursor: hasMore ? encodeCursor(offset + limit) : null };
      if (applyPublicCache(req, reply, payload)) return reply;
      return payload;
    },
  );
};
export default promotionPublicRoutes;
