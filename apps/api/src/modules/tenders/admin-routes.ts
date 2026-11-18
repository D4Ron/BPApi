/** Admin CRUD for tenders (display only in v1, with offline reply details). */
import { Admin } from '@kapi/bonplan-contracts';
import { and, count, desc, eq, exists, ilike, inArray, isNull, or, type SQL } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { isVisible } from '../../db/schema/content.ts';
import { audit } from '../../lib/audit.ts';
import { dateOrNull, iso, isoOrNull } from '../../lib/dates.ts';
import { notFound } from '../../lib/errors.ts';
import { renderMarkdown } from '../../lib/markdown.ts';
import { slugify } from '../../lib/slug.ts';
import { assertSiteAccess, currentUser } from '../../plugins/access.ts';
import { toAdminAsset } from '../../routes/admin/assets.ts';
import { assertPublicAssets, contentKit, likeEscape, publishWindow } from '../../services/content.ts';
import { loadAssets } from '../../services/public-content.ts';
import { effectivePhase, effectivePhaseSql } from './phase.ts';
import { tenders, tenderTranslations } from './schema.ts';

type TenderRow = typeof tenders.$inferSelect;

const tenderAdminRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage, events } = app.ctx;
  const tags = ['admin'];
  const anyAdmin = { access: { kind: 'admin' as const } };
  const kit = contentKit<TenderRow>(app, {
    type: 'tender',
    table: tenders,
    sectionType: 'tenders',
    moduleKey: 'tenders',
  });

  /** Editors also see tenders their sites issue (§4.1: "tenders their sites own"). */
  function scope(req: FastifyRequest): SQL | undefined {
    const base = kit.scopeFilter(req);
    if (!base) return undefined;
    return or(base, inArray(tenders.ownerSiteId, currentUser(req).siteIds));
  }

  async function hydrate(rows: TenderRow[]) {
    const ids = rows.map((r) => r.id);
    if (!ids.length) return [];
    const [trs, pls, docs] = await Promise.all([
      db.select().from(tenderTranslations).where(inArray(tenderTranslations.tenderId, ids)),
      kit.placementsOf(ids),
      loadAssets(
        app,
        rows.flatMap((r) => r.documentAssetIds),
      ),
    ]);
    return rows.map((t) => ({
      id: t.id,
      status: t.status,
      publishAt: isoOrNull(t.publishAt),
      unpublishAt: isoOrNull(t.unpublishAt),
      source: t.source,
      sourceSiteId: t.sourceSiteId,
      externalId: t.externalId,
      ownerSiteId: t.ownerSiteId,
      reference: t.reference,
      location: t.location,
      deadline: isoOrNull(t.deadline),
      phase: t.phase,
      effectivePhase: effectivePhase(t),
      documentAssetIds: t.documentAssetIds,
      documents: t.documentAssetIds.flatMap((id) => {
        const a = docs.get(id);
        return a ? [toAdminAsset(a, storage)] : [];
      }),
      submissionEmail: t.submissionEmail,
      submissionUrl: t.submissionUrl,
      translations: trs
        .filter((x) => x.tenderId === t.id)
        .map((x) => ({
          locale: x.locale,
          title: x.title,
          slug: x.slug,
          excerpt: x.excerpt,
          bodyMd: x.bodyMd,
          bodyHtml: x.bodyHtml,
          submissionInstructions: x.submissionInstructions,
        })),
      placements: kit.toPlacements(pls, t.id),
      visible: isVisible(t),
      createdAt: iso(t.createdAt),
      updatedAt: iso(t.updatedAt),
    }));
  }

  async function getManageable(req: FastifyRequest, id: string) {
    const user = currentUser(req);
    if (user.role !== 'super_admin') {
      const [own] = await db
        .select()
        .from(tenders)
        .where(and(eq(tenders.id, id), isNull(tenders.deletedAt), inArray(tenders.ownerSiteId, user.siteIds)));
      if (own) return own;
    }
    return kit.getManageable(req, id);
  }

  async function validate(req: FastifyRequest, body: Admin.TenderBody) {
    assertSiteAccess(req, body.ownerSiteId); // editors issue tenders only for their own sites
    if (!(await app.ctx.sites.byId(body.ownerSiteId))) throw notFound();
    await assertPublicAssets(app, body.documentAssetIds, { path: 'body.documentAssetIds', kind: 'document' });
  }

  const rowValues = (body: Admin.TenderBody) => ({
    ...publishWindow(body),
    ownerSiteId: body.ownerSiteId,
    reference: body.reference,
    location: body.location,
    deadline: dateOrNull(body.deadline),
    phase: body.phase,
    documentAssetIds: [...new Set(body.documentAssetIds)],
    submissionEmail: body.submissionEmail,
    submissionUrl: body.submissionUrl,
  });

  const translationRows = (tenderId: string, body: Admin.TenderBody) =>
    body.translations.map((t) => ({
      tenderId,
      locale: t.locale,
      title: t.title,
      slug: t.slug ?? slugify(t.title),
      excerpt: t.excerpt,
      bodyMd: t.bodyMd,
      bodyHtml: renderMarkdown(t.bodyMd),
      submissionInstructions: t.submissionInstructions,
    }));

  app.get(
    '/tenders',
    {
      config: anyAdmin,
      schema: { tags, querystring: Admin.TenderAdminListQuery, response: { 200: Admin.AdminTenderList } },
    },
    async (req) => {
      const { siteId, status, source, phase, q, limit, offset } = req.query;
      const where: (SQL | undefined)[] = [isNull(tenders.deletedAt), scope(req)];
      if (siteId) {
        assertSiteAccess(req, siteId);
        where.push(or(kit.placedOnSites([siteId]), eq(tenders.ownerSiteId, siteId)));
      }
      if (status) where.push(eq(tenders.status, status));
      if (source) where.push(eq(tenders.source, source));
      if (phase) where.push(eq(effectivePhaseSql, phase));
      if (q) {
        where.push(
          or(
            ilike(tenders.reference, likeEscape(q)),
            exists(
              db
                .select({ one: tenderTranslations.locale })
                .from(tenderTranslations)
                .where(
                  and(eq(tenderTranslations.tenderId, tenders.id), ilike(tenderTranslations.title, likeEscape(q))),
                ),
            ),
          ),
        );
      }
      const cond = and(...where);
      const [rows, [total]] = await Promise.all([
        db.select().from(tenders).where(cond).orderBy(desc(tenders.updatedAt)).limit(limit).offset(offset),
        db.select({ n: count() }).from(tenders).where(cond),
      ]);
      return { items: await hydrate(rows), total: total?.n ?? 0 };
    },
  );

  app.get(
    '/tenders/:id',
    { config: anyAdmin, schema: { tags, params: Admin.IdParams, response: { 200: Admin.AdminTender } } },
    async (req) => (await hydrate([await getManageable(req, req.params.id)]))[0]!,
  );

  app.post(
    '/tenders',
    { config: anyAdmin, schema: { tags, body: Admin.TenderBody, response: { 200: Admin.AdminTender } } },
    async (req) => {
      const user = currentUser(req);
      await validate(req, req.body);
      const final = await kit.resolvePlacements(req, req.body.placements, []);
      const row = await db.transaction(async (tx) => {
        const [t] = await tx
          .insert(tenders)
          .values({ ...rowValues(req.body), source: 'admin', createdByUserId: user.id })
          .returning();
        await tx.insert(tenderTranslations).values(translationRows(t!.id, req.body));
        await kit.replacePlacements(tx, t!.id, final);
        return t!;
      });
      await audit(db, req, {
        action: 'tender.create',
        targetType: 'tender',
        targetId: row.id,
        siteId: row.ownerSiteId,
        details: { reference: row.reference, status: row.status, sites: [...new Set(final.map((p) => p.siteId))] },
      });
      await events.onChange({
        type: 'tender',
        id: row.id,
        before: null,
        after: row,
        sitesBefore: [],
        sitesAfter: final.map((p) => p.siteId),
        deadline: row.deadline,
      });
      return (await hydrate([row]))[0]!;
    },
  );

  app.put(
    '/tenders/:id',
    {
      config: anyAdmin,
      schema: {
        tags,
        summary: "Remplacer un appel d'offres",
        params: Admin.IdParams,
        body: Admin.TenderBody,
        response: { 200: Admin.AdminTender },
      },
    },
    async (req) => {
      const before = await getManageable(req, req.params.id);
      await validate(req, req.body);
      const existing = await kit.placementsOf([before.id]);
      const final = await kit.resolvePlacements(req, req.body.placements, existing);
      const row = await db.transaction(async (tx) => {
        const [t] = await tx
          .update(tenders)
          .set({ ...rowValues(req.body), updatedAt: new Date() })
          .where(eq(tenders.id, before.id))
          .returning();
        await tx.delete(tenderTranslations).where(eq(tenderTranslations.tenderId, before.id));
        await tx.insert(tenderTranslations).values(translationRows(before.id, req.body));
        await kit.replacePlacements(tx, before.id, final);
        return t!;
      });
      await audit(db, req, {
        action: 'tender.update',
        targetType: 'tender',
        targetId: row.id,
        siteId: row.ownerSiteId,
        details: { reference: row.reference, phase: row.phase, phaseBefore: before.phase, status: row.status },
      });
      await events.onChange({
        type: 'tender',
        id: row.id,
        before,
        after: row,
        sitesBefore: existing.map((p) => p.siteId),
        sitesAfter: final.map((p) => p.siteId),
        deadline: row.deadline,
      });
      return (await hydrate([row]))[0]!;
    },
  );

  app.delete(
    '/tenders/:id',
    {
      config: anyAdmin,
      schema: {
        tags,
        summary: "Supprimer (logiquement) un appel d'offres",
        params: Admin.IdParams,
        response: { 200: Admin.Ok },
      },
    },
    async (req) => {
      const before = await getManageable(req, req.params.id);
      const existing = await kit.placementsOf([before.id]);
      kit.assertCanDelete(req, existing);
      const [row] = await db
        .update(tenders)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(eq(tenders.id, before.id))
        .returning();
      await audit(db, req, {
        action: 'tender.delete',
        targetType: 'tender',
        targetId: before.id,
        siteId: before.ownerSiteId,
        details: { reference: before.reference },
      });
      const sites = existing.map((p) => p.siteId);
      await events.onChange({
        type: 'tender',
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

export default tenderAdminRoutes;
