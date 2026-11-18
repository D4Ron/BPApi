import { Pub } from '@kapi/bonplan-contracts';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { iso } from '../../lib/dates.ts';
import { notFound } from '../../lib/errors.ts';
import { applyPublicCache } from '../../lib/http-cache.ts';
import { resolveLocale } from '../../lib/locale.ts';
import { listPlaced, loadAssets, type PlacedRow, pickTranslation, publicImage } from '../../services/public-content.ts';
import type { SiteRow } from '../../services/sites.ts';
import { articles, articleTranslations } from './schema.ts';

const articlePublicRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage } = app.ctx;
  const config = {
    access: { kind: 'public' as const, module: 'articles' },
    rateLimit: { max: 120, timeWindow: '1 minute' },
  };
  const security = [{ publishableKey: [] }];

  async function render(site: SiteRow, locale: string, rows: PlacedRow[]) {
    const ids = rows.map((r) => r.id);
    if (!ids.length) return [];
    const [items, trs] = await Promise.all([
      db.select().from(articles).where(inArray(articles.id, ids)),
      db
        .select()
        .from(articleTranslations)
        .where(
          and(
            inArray(articleTranslations.articleId, ids),
            inArray(articleTranslations.locale, [locale, site.defaultLocale]),
          ),
        ),
    ]);
    const covers = await loadAssets(
      app,
      items.map((a) => a.coverAssetId),
    );
    return rows.flatMap((r) => {
      const a = items.find((x) => x.id === r.id);
      const t = pickTranslation(
        trs.filter((x) => x.articleId === r.id),
        locale,
        site.defaultLocale,
      );
      if (!a || !t) return [];
      return [
        {
          id: a.id,
          locale: t.locale,
          title: t.title,
          slug: t.slug,
          excerpt: t.excerpt,
          author: a.author,
          cover: publicImage(a.coverAssetId ? covers.get(a.coverAssetId) : undefined, storage),
          section: r.section,
          pinned: r.pinned,
          position: r.position,
          publishAt: iso(a.publishAt!),
          updatedAt: iso(a.updatedAt),
          bodyMd: t.bodyMd,
          bodyHtml: t.bodyHtml,
        },
      ];
    });
  }

  app.get(
    '/articles',
    {
      config,
      schema: {
        tags: ['public'],
        summary: 'Actualités visibles du site',
        security,
        params: Pub.SiteParams,
        querystring: Pub.ArticleListQuery,
        response: { 200: Pub.PublicArticleList },
      },
    },
    async (req, reply) => {
      const site = req.publicSite!;
      const locale = resolveLocale(site, req.query.locale);
      const { rows, nextCursor } = await listPlaced(app, {
        type: 'article',
        table: articles,
        sectionType: 'articles',
        siteId: site.id,
        section: req.query.section,
        limit: req.query.limit,
        cursor: req.query.cursor,
      });
      const payload = {
        locale,
        items: (await render(site, locale, rows)).map(({ bodyMd: _m, bodyHtml: _h, ...s }) => s),
        nextCursor,
      };
      if (applyPublicCache(req, reply, payload)) return reply;
      return payload;
    },
  );

  app.get(
    '/articles/:slug',
    {
      config,
      schema: {
        tags: ['public'],
        summary: 'Un article, par slug (dans n’importe quelle langue du site)',
        security,
        params: Pub.ArticleParams,
        querystring: Pub.LocaleQueryOnly,
        response: { 200: Pub.PublicArticle },
      },
    },
    async (req, reply) => {
      const site = req.publicSite!;
      const locale = resolveLocale(site, req.query.locale);
      // The slug may come from any language; the body is returned in the requested one.
      const matches = await db
        .select({ id: articleTranslations.articleId })
        .from(articleTranslations)
        .where(and(eq(articleTranslations.slug, req.params.slug), inArray(articleTranslations.locale, site.locales)));
      const ids = matches.map((m) => m.id);
      if (!ids.length) throw notFound();
      const { rows } = await listPlaced(app, {
        type: 'article',
        table: articles,
        sectionType: 'articles',
        siteId: site.id,
        where: [inArray(articles.id, ids)],
        limit: 1,
      });
      const [item] = await render(site, locale, rows);
      if (!item) throw notFound();
      if (applyPublicCache(req, reply, item)) return reply;
      return item;
    },
  );
};
export default articlePublicRoutes;
