import { Pub } from '@kapi/bonplan-contracts';
import { and, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { iso, isoOrNull } from '../../lib/dates.ts';
import { applyPublicCache } from '../../lib/http-cache.ts';
import { resolveLocale } from '../../lib/locale.ts';
import { listPlaced, loadAssets, pickTranslation, publicImage } from '../../services/public-content.ts';
import { resolvePage } from './manifest.ts';
import { promotions, promotionTranslations } from './schema.ts';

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
      const settings = (await modules.forSite(site.id)).get('promotions')?.settings as {
        maxPerPage: number;
        page: Pub.PromotionsPageSettings;
      };
      const { rows, nextCursor } = await listPlaced(app, {
        type: 'promotion',
        table: promotions,
        sectionType: 'promotions',
        siteId: site.id,
        section: req.query.section,
        limit: Math.min(req.query.limit, settings.maxPerPage),
        cursor: req.query.cursor,
      });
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
                  inArray(promotionTranslations.locale, [locale, site.defaultLocale]),
                ),
              ),
          ])
        : [[], []];
      const imgs = await loadAssets(app, [...items.map((p) => p.imageAssetId), ...trs.map((t) => t.imageAssetId)]);

      const out = rows.flatMap((r) => {
        const p = items.find((x) => x.id === r.id);
        const t = pickTranslation(
          trs.filter((x) => x.promotionId === r.id),
          locale,
          site.defaultLocale,
        );
        if (!p || !t) return []; // no text in this site's languages: not shown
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
            // The language's own poster when it has one, else the promotion's image.
            image: publicImage(
              (t.imageAssetId ?? p.imageAssetId) ? imgs.get((t.imageAssetId ?? p.imageAssetId)!) : undefined,
              storage,
            ),
            section: r.section,
            pinned: r.pinned,
            position: r.position,
            publishAt: iso(p.publishAt!),
            unpublishAt: isoOrNull(p.unpublishAt),
            updatedAt: iso(p.updatedAt),
          },
        ];
      });

      const payload = { locale, items: out, nextCursor, page: resolvePage(settings.page, locale) };
      if (applyPublicCache(req, reply, payload)) return reply;
      return payload;
    },
  );
};
export default promotionPublicRoutes;
