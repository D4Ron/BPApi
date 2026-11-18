import { Pub } from '@kapi/bonplan-contracts';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sites } from '../../db/schema/core.ts';
import { iso, isoOrNull } from '../../lib/dates.ts';
import { notFound } from '../../lib/errors.ts';
import { applyPublicCache } from '../../lib/http-cache.ts';
import { resolveLocale } from '../../lib/locale.ts';
import {
  listPlaced,
  loadAssets,
  type PlacedRow,
  pickTranslation,
  publicDocument,
} from '../../services/public-content.ts';
import type { SiteRow } from '../../services/sites.ts';
import { effectivePhase, effectivePhaseSql } from './phase.ts';
import { tenders, tenderTranslations } from './schema.ts';

const tenderPublicRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage, modules } = app.ctx;
  const config = {
    access: { kind: 'public' as const, module: 'tenders' },
    rateLimit: { max: 120, timeWindow: '1 minute' },
  };
  const security = [{ publishableKey: [] }];

  async function render(site: SiteRow, locale: string, rows: PlacedRow[]) {
    const ids = rows.map((r) => r.id);
    if (!ids.length) return [];
    const [items, trs] = await Promise.all([
      db.select().from(tenders).where(inArray(tenders.id, ids)),
      db
        .select()
        .from(tenderTranslations)
        .where(
          and(
            inArray(tenderTranslations.tenderId, ids),
            inArray(tenderTranslations.locale, [locale, site.defaultLocale]),
          ),
        ),
    ]);
    const owners = await db
      .select({ id: sites.id, slug: sites.slug, name: sites.name })
      .from(sites)
      .where(
        inArray(
          sites.id,
          items.map((t) => t.ownerSiteId),
        ),
      );
    const docs = await loadAssets(
      app,
      items.flatMap((t) => t.documentAssetIds),
    );
    const settings = (await modules.forSite(site.id)).get('tenders')?.settings as { defaultSubmissionEmail?: string };

    return rows.flatMap((r) => {
      const t = items.find((x) => x.id === r.id);
      const tr = pickTranslation(
        trs.filter((x) => x.tenderId === r.id),
        locale,
        site.defaultLocale,
      );
      const owner = owners.find((o) => o.id === t?.ownerSiteId);
      if (!t || !tr || !owner) return [];
      const summary = {
        id: t.id,
        reference: t.reference,
        locale: tr.locale,
        title: tr.title,
        slug: tr.slug,
        excerpt: tr.excerpt,
        location: t.location,
        deadline: isoOrNull(t.deadline),
        phase: effectivePhase(t),
        issuer: { slug: owner.slug, name: owner.name },
        section: r.section,
        pinned: r.pinned,
        position: r.position,
        publishAt: iso(t.publishAt!),
        updatedAt: iso(t.updatedAt),
      };
      return [
        {
          ...summary,
          bodyMd: tr.bodyMd,
          bodyHtml: tr.bodyHtml,
          documents: t.documentAssetIds.flatMap((id) => {
            const d = publicDocument(docs.get(id), storage);
            return d ? [d] : [];
          }),
          submission: {
            email: t.submissionEmail ?? settings.defaultSubmissionEmail ?? null,
            url: t.submissionUrl,
            instructions: tr.submissionInstructions,
          },
        },
      ];
    });
  }

  app.get(
    '/tenders',
    {
      config,
      schema: {
        tags: ['public'],
        summary: "Appels d'offres visibles du site",
        security,
        params: Pub.SiteParams,
        querystring: Pub.TenderListQuery,
        response: { 200: Pub.PublicTenderList },
      },
    },
    async (req, reply) => {
      const site = req.publicSite!;
      const locale = resolveLocale(site, req.query.locale);
      const { rows, nextCursor } = await listPlaced(app, {
        type: 'tender',
        table: tenders,
        sectionType: 'tenders',
        siteId: site.id,
        section: req.query.section,
        where: req.query.phase ? [eq(effectivePhaseSql, req.query.phase)] : [],
        limit: req.query.limit,
        cursor: req.query.cursor,
      });
      const payload = {
        locale,
        items: (await render(site, locale, rows)).map(
          ({ bodyMd: _m, bodyHtml: _h, documents: _d, submission: _s, ...s }) => s,
        ),
        nextCursor,
      };
      if (applyPublicCache(req, reply, payload)) return reply;
      return payload;
    },
  );

  app.get(
    '/tenders/:reference',
    {
      config,
      schema: {
        tags: ['public'],
        summary: "Un appel d'offres, par référence",
        security,
        params: Pub.TenderParams,
        querystring: Pub.LocaleQueryOnly,
        response: { 200: Pub.PublicTender },
      },
    },
    async (req, reply) => {
      const site = req.publicSite!;
      const locale = resolveLocale(site, req.query.locale);
      const { rows } = await listPlaced(app, {
        type: 'tender',
        table: tenders,
        sectionType: 'tenders',
        siteId: site.id,
        where: [eq(tenders.reference, req.params.reference)],
        limit: 1,
      });
      const [item] = await render(site, locale, rows);
      if (!item) throw notFound();
      if (applyPublicCache(req, reply, item)) return reply;
      return item;
    },
  );
};
export default tenderPublicRoutes;
