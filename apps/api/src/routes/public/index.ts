/** Public, site-scoped reads. Publishable key + origin allowlist (see plugins/access.ts). */
import { Pub } from '@kapi/bonplan-contracts';
import { and, asc, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sections } from '../../db/schema/core.ts';
import { applyPublicCache } from '../../lib/http-cache.ts';
import { resolveLocale } from '../../lib/locale.ts';

const publicRoutes: FastifyPluginAsyncZod = async (app) => {
  const config = { access: { kind: 'public' as const }, rateLimit: { max: 120, timeWindow: '1 minute' } };
  const security = [{ publishableKey: [] }];

  app.get(
    '',
    {
      config,
      schema: {
        tags: ['public'],
        summary: 'Site: langues et modules activés',
        security,
        params: Pub.SiteParams,
        response: { 200: Pub.PublicSite },
      },
    },
    async (req, reply) => {
      const site = req.publicSite!;
      const payload = {
        slug: site.slug,
        name: site.name,
        defaultLocale: site.defaultLocale,
        locales: site.locales,
        routeBase: site.routeBase,
        modules: await app.ctx.modules.publicState(site.id),
      };
      if (applyPublicCache(req, reply, payload)) return reply;
      return payload;
    },
  );

  app.get(
    '/sections',
    {
      config,
      schema: {
        tags: ['public'],
        summary: 'Sections visibles du site (menu Bon Plan)',
        security,
        params: Pub.SiteParams,
        querystring: Pub.LocaleQueryOnly,
        response: { 200: Pub.PublicSectionList },
      },
    },
    async (req, reply) => {
      const site = req.publicSite!;
      const locale = resolveLocale(site, req.query.locale);
      const rows = await app.ctx.db
        .select()
        .from(sections)
        .where(and(eq(sections.siteId, site.id), eq(sections.visible, true)))
        .orderBy(asc(sections.position), asc(sections.slug));
      const states = await app.ctx.modules.forSite(site.id);
      const base = site.routeBase.replace(/\/+$/, '');
      const items = rows
        .filter((s) => {
          if (s.type === 'link') return true;
          const m = app.ctx.modules.moduleForSectionType(s.type);
          return !!m && !!states.get(m.key)?.enabled;
        })
        .map((s) => ({
          slug: s.slug,
          type: s.type,
          title: s.titles[locale] ?? s.titles[site.defaultLocale] ?? Object.values(s.titles)[0] ?? s.slug,
          position: s.position,
          href: s.type === 'link' ? (s.linkUrl ?? '') : `${base}/${s.slug}`,
          external: s.type === 'link' && /^https?:\/\//.test(s.linkUrl ?? ''),
        }));
      const payload = { locale, items };
      if (applyPublicCache(req, reply, payload)) return reply;
      return payload;
    },
  );
};
export default publicRoutes;
