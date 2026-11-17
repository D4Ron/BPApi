/** Columns and constraints shared by every content type (promotions, articles, tenders). */
import { type SQL, sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { check, index, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { apiKeys, createdAt, id, sites, ts, updatedAt, users } from './core.ts';

export const contentStatuses = ['draft', 'in_review', 'published', 'archived'] as const;

export const contentCoreColumns = () => ({
  id: id(),
  status: text('status', { enum: contentStatuses }).notNull().default('draft'),
  publishAt: ts('publish_at'),
  unpublishAt: ts('unpublish_at'),
  source: text('source', { enum: ['admin', 'ingest'] })
    .notNull()
    .default('admin'),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdByKeyId: uuid('created_by_key_id').references(() => apiKeys.id, { onDelete: 'set null' }),
  /** Site of the ingestion key that created the item; scopes `externalId`. */
  sourceSiteId: uuid('source_site_id').references(() => sites.id, { onDelete: 'set null' }),
  externalId: text('external_id'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: ts('deleted_at'),
});

type CoreCols = {
  status: PgColumn;
  publishAt: PgColumn;
  unpublishAt: PgColumn;
  source: PgColumn;
  sourceSiteId: PgColumn;
  externalId: PgColumn;
};

export const contentCoreConstraints = (table: string, t: CoreCols) => [
  check(`${table}_status_check`, sql`${t.status} IN ('draft', 'in_review', 'published', 'archived')`),
  check(`${table}_source_check`, sql`${t.source} IN ('admin', 'ingest')`),
  check(
    `${table}_window_check`,
    sql`${t.unpublishAt} IS NULL OR ${t.publishAt} IS NULL OR ${t.unpublishAt} > ${t.publishAt}`,
  ),
  index(`${table}_status_publish_idx`).on(t.status, t.publishAt),
  uniqueIndex(`${table}_external_id_key`).on(t.sourceSiteId, t.externalId).where(sql`${t.externalId} IS NOT NULL`),
];

/** "Visible to the public" (CLAUDE.md §4.2), as SQL. No cron needed for expiry. */
export const visibleNow = (t: {
  status: PgColumn;
  publishAt: PgColumn;
  unpublishAt: PgColumn;
  deletedAt: PgColumn;
}): SQL =>
  sql`(${t.status} = 'published' AND ${t.deletedAt} IS NULL AND ${t.publishAt} <= now() AND (${t.unpublishAt} IS NULL OR ${t.unpublishAt} > now()))`;

/** Same rule in JS, for deciding which webhook event a change produces. */
export function isVisible(
  row: {
    status: string;
    publishAt: Date | null;
    unpublishAt: Date | null;
    deletedAt?: Date | null;
  },
  now = new Date(),
): boolean {
  return (
    row.status === 'published' &&
    !row.deletedAt &&
    row.publishAt !== null &&
    row.publishAt <= now &&
    (row.unpublishAt === null || row.unpublishAt > now)
  );
}
