/**
 * Shared admin logic for the content types (promotions, articles, tenders): editor scoping,
 * placements across sites, asset checks and the publish window. Each module keeps its own
 * fields, routes and translations; this file holds the rules that must stay identical.
 *
 * Scope rules: super admins manage everything. An editor manages an item placed on one of their
 * sites (or one they created and have not placed yet), and can only add or remove placements on
 * their own sites; placements on other sites are kept as they are.
 */
import type { Admin, ContentType, SectionType } from '@kapi/bonplan-contracts';
import { and, eq, exists, inArray, isNull, or, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Tx } from '../db/client.ts';
import { assets, contentPlacements, sections } from '../db/schema/core.ts';
import { dateOrNull } from '../lib/dates.ts';
import { AppError, forbidden, notFound } from '../lib/errors.ts';
import { currentUser } from '../plugins/access.ts';

export type Placement = Admin.Placement;

type ContentTable = PgTable & { id: PgColumn; createdByUserId: PgColumn; deletedAt: PgColumn };
type BaseRow = { id: string; createdByUserId: string | null; deletedAt: Date | null };

export const FRENCH_LABEL: Record<ContentType, string> = {
  promotion: 'promotion',
  article: 'article',
  tender: "appel d'offres",
};

export function contentKit<Row extends BaseRow>(
  app: FastifyInstance,
  opts: { type: ContentType; table: ContentTable; sectionType: SectionType; moduleKey: string },
) {
  const { db, modules } = app.ctx;
  const { type, table, sectionType, moduleKey } = opts;

  const placedOnSites = (siteIds: string[]) =>
    exists(
      db
        .select({ one: contentPlacements.id })
        .from(contentPlacements)
        .where(
          and(
            eq(contentPlacements.contentType, type),
            eq(contentPlacements.contentId, table.id),
            inArray(contentPlacements.siteId, siteIds),
          ),
        ),
    );

  /** SQL restricting rows to what the current user may manage (undefined for super admins). */
  function scopeFilter(req: FastifyRequest): SQL | undefined {
    const user = currentUser(req);
    if (user.role === 'super_admin') return undefined;
    return or(placedOnSites(user.siteIds), eq(table.createdByUserId, user.id));
  }

  async function placementsOf(ids: string[]) {
    if (!ids.length) return [];
    return db
      .select()
      .from(contentPlacements)
      .where(and(eq(contentPlacements.contentType, type), inArray(contentPlacements.contentId, ids)));
  }

  const toPlacements = (rows: Awaited<ReturnType<typeof placementsOf>>, id: string): Placement[] =>
    rows
      .filter((pl) => pl.contentId === id)
      .map((pl) => ({ siteId: pl.siteId, sectionId: pl.sectionId, position: pl.position, pinned: pl.pinned }));

  async function getManageable(req: FastifyRequest, id: string): Promise<Row> {
    const [row] = (await db
      .select()
      .from(table)
      .where(and(eq(table.id, id), isNull(table.deletedAt)))) as unknown as Row[];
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
  async function resolvePlacements(req: FastifyRequest, requested: Placement[], existing: Placement[]) {
    const user = currentUser(req);
    const editable = (siteId: string) => user.role === 'super_admin' || user.siteIds.includes(siteId);
    for (const p of requested) if (!editable(p.siteId)) throw forbidden();
    const kept = existing.filter((p) => !editable(p.siteId));
    const bySection = new Map<string, Placement>();
    for (const p of [...kept, ...requested]) bySection.set(p.sectionId, p);
    const final = [...bySection.values()];
    await validateNewPlacements(final, existing);
    return final;
  }

  async function validateNewPlacements(final: Placement[], existing: Placement[]) {
    const fresh = final.filter((p) => !existing.some((e) => e.sectionId === p.sectionId && e.siteId === p.siteId));
    if (!fresh.length) return;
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
      if (!s || s.siteId !== p.siteId || s.type !== sectionType) {
        throw new AppError(422, 'invalid_placement', {
          detail: `La section doit appartenir au site et être de type « ${sectionType} ».`,
        });
      }
      if (!(await modules.isEnabled(p.siteId, moduleKey))) throw new AppError(422, 'module_disabled');
    }
  }

  async function replacePlacements(tx: Tx, id: string, final: Placement[]) {
    await tx
      .delete(contentPlacements)
      .where(and(eq(contentPlacements.contentType, type), eq(contentPlacements.contentId, id)));
    if (final.length) {
      await tx.insert(contentPlacements).values(final.map((p) => ({ contentType: type, contentId: id, ...p })));
    }
  }

  /** Editors may not delete an item that is also published outside their sites. */
  function assertCanDelete(req: FastifyRequest, existing: Placement[]) {
    const user = currentUser(req);
    if (user.role !== 'super_admin' && existing.some((p) => !user.siteIds.includes(p.siteId))) {
      throw new AppError(403, 'forbidden', {
        detail: `Ce contenu (${FRENCH_LABEL[type]}) est aussi publié sur des sites hors de votre périmètre.`,
      });
    }
  }

  return {
    placedOnSites,
    scopeFilter,
    placementsOf,
    toPlacements,
    getManageable,
    resolvePlacements,
    validateNewPlacements,
    replacePlacements,
    assertCanDelete,
  };
}

/** Publishing without a date means "now"; the window rule then applies (CLAUDE.md §4.2). */
export function publishWindow(body: { status: string; publishAt: string | null; unpublishAt: string | null }) {
  return {
    status: body.status as 'draft' | 'in_review' | 'published' | 'archived',
    publishAt: dateOrNull(body.publishAt) ?? (body.status === 'published' ? new Date() : null),
    unpublishAt: dateOrNull(body.unpublishAt),
  };
}

/** A public asset that exists and (for non-central uploads) passed the antivirus scan. */
export async function assertPublicAssets(
  app: FastifyInstance,
  ids: string[],
  opts: { path: string; kind: 'image' | 'document' | 'any' },
) {
  if (!ids.length) return;
  const rows = await app.ctx.db.select().from(assets).where(inArray(assets.id, ids));
  for (const id of ids) {
    const a = rows.find((r) => r.id === id);
    const kindOk =
      opts.kind === 'any' || (opts.kind === 'image' ? a?.mime.startsWith('image/') : a?.mime === 'application/pdf');
    if (!a || a.deletedAt || a.bucket !== 'public' || !kindOk || !['clean', 'skipped'].includes(a.scanStatus)) {
      throw new AppError(422, 'validation_failed', { errors: [{ path: opts.path, message: 'fichier introuvable' }] });
    }
  }
}

/** Escapes LIKE wildcards in user search text. */
export const likeEscape = (q: string) => `%${q.replace(/[%_\\]/g, '\\$&')}%`;
