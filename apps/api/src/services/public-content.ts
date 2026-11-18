/** Shared public-read helpers: what is placed and visible on a site, in what order, one page at a time. */
import type { ContentType, SectionType } from '@kapi/bonplan-contracts';
import { and, asc, desc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { FastifyInstance } from 'fastify';
import { visibleNow } from '../db/schema/content.ts';
import { assets, contentPlacements, sections } from '../db/schema/core.ts';
import { AppError } from '../lib/errors.ts';
import type { Storage } from '../lib/storage.ts';

/** Opaque cursor; today an offset, so the encoding can change without breaking clients. */
export const encodeCursor = (offset: number) => Buffer.from(`o:${offset}`).toString('base64url');
export function decodeCursor(c: string | undefined): number {
  if (!c) return 0;
  const m = /^o:(\d{1,6})$/.exec(Buffer.from(c, 'base64url').toString());
  if (!m) throw new AppError(400, 'bad_request', { detail: 'Curseur invalide.' });
  return Number(m[1]);
}

type VisibleTable = PgTable & {
  id: PgColumn;
  status: PgColumn;
  publishAt: PgColumn;
  unpublishAt: PgColumn;
  deletedAt: PgColumn;
};

export type PlacedRow = { id: string; pinned: boolean; position: number; section: string };

/**
 * Ids of `type` items placed on the site's visible sections of `sectionType` and visible now,
 * ordered pinned first, then by position, then newest. One row per item even when it sits in
 * two sections of the same site (best placement wins).
 */
export async function listPlaced(
  app: FastifyInstance,
  opts: {
    type: ContentType;
    table: VisibleTable;
    sectionType: SectionType;
    siteId: string;
    section?: string | undefined;
    where?: SQL[];
    limit: number;
    cursor?: string | undefined;
  },
): Promise<{ rows: PlacedRow[]; nextCursor: string | null }> {
  const { db } = app.ctx;
  const t = opts.table;
  const offset = decodeCursor(opts.cursor);
  const filters: SQL[] = [
    eq(contentPlacements.siteId, opts.siteId),
    eq(contentPlacements.contentType, opts.type),
    eq(sections.type, opts.sectionType),
    eq(sections.visible, true),
    visibleNow(t),
    ...(opts.where ?? []),
  ];
  if (opts.section) filters.push(eq(sections.slug, opts.section));

  const placed = db
    .selectDistinctOn([t.id], {
      id: sql<string>`${t.id}`.as('id'),
      pinned: contentPlacements.pinned,
      position: contentPlacements.position,
      section: sections.slug,
      publishAt: sql<Date>`${t.publishAt}`.as('publish_at'),
    })
    .from(contentPlacements)
    .innerJoin(t, eq(t.id, contentPlacements.contentId))
    .innerJoin(sections, eq(sections.id, contentPlacements.sectionId))
    .where(and(...filters))
    .orderBy(t.id, desc(contentPlacements.pinned), asc(contentPlacements.position))
    .as('placed');

  const page = await db
    .select({ id: placed.id, pinned: placed.pinned, position: placed.position, section: placed.section })
    .from(placed)
    .orderBy(desc(placed.pinned), asc(placed.position), sql`${placed.publishAt} DESC NULLS LAST`, asc(placed.id))
    .limit(opts.limit + 1)
    .offset(offset);
  return {
    rows: page.slice(0, opts.limit),
    nextCursor: page.length > opts.limit ? encodeCursor(offset + opts.limit) : null,
  };
}

/** Requested locale first, then the site's default; null when neither exists (item not shown). */
export function pickTranslation<T extends { locale: string }>(rows: T[], locale: string, fallback: string) {
  return rows.find((r) => r.locale === locale) ?? rows.find((r) => r.locale === fallback) ?? null;
}

export async function loadAssets(app: FastifyInstance, ids: (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map<string, typeof assets.$inferSelect>();
  const rows = await app.ctx.db.select().from(assets).where(inArray(assets.id, wanted));
  return new Map(rows.filter((a) => !a.deletedAt && a.bucket === 'public').map((a) => [a.id, a]));
}

export function publicImage(a: typeof assets.$inferSelect | undefined, storage: Storage) {
  if (!a) return null;
  return {
    url: storage.publicUrl(a.key),
    width: a.width,
    height: a.height,
    placeholder: a.placeholder,
    variants: a.variants.map((v) => ({
      format: v.format,
      width: v.width,
      height: v.height,
      url: storage.publicUrl(v.key),
    })),
  };
}

export function publicDocument(a: typeof assets.$inferSelect | undefined, storage: Storage) {
  if (!a) return null;
  return { url: storage.publicUrl(a.key), name: a.originalName, mime: a.mime, size: a.size };
}
