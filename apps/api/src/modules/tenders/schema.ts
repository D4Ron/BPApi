/** Tables for the `tenders` module. Read API and admin CRUD arrive in rollout phase 3. */
import { sql } from 'drizzle-orm';
import { check, index, pgTable, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { contentCoreColumns, contentCoreConstraints } from '../../db/schema/content.ts';
import { sites, ts } from '../../db/schema/core.ts';

export const tenders = pgTable(
  'tenders',
  {
    ...contentCoreColumns(),
    /** The company issuing the tender; responses (future module) route to its recipients. */
    ownerSiteId: uuid('owner_site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'restrict' }),
    reference: text('reference').notNull(),
    location: text('location'),
    /** Null means open-ended (replaces atogo's 'Ouvert'). */
    deadline: ts('deadline'),
    phase: text('phase', { enum: ['open', 'evaluating', 'closed', 'awarded', 'cancelled'] })
      .notNull()
      .default('open'),
    documentAssetIds: uuid('document_asset_ids').array().notNull().default(sql`'{}'::uuid[]`),
    submissionEmail: text('submission_email'),
    submissionUrl: text('submission_url'),
  },
  (t) => [
    ...contentCoreConstraints('tenders', t),
    uniqueIndex('tenders_reference_key').on(t.reference),
    index('tenders_phase_deadline_idx').on(t.phase, t.deadline),
    check('tenders_phase_check', sql`${t.phase} IN ('open', 'evaluating', 'closed', 'awarded', 'cancelled')`),
  ],
);

export const tenderTranslations = pgTable(
  'tender_translations',
  {
    tenderId: uuid('tender_id')
      .notNull()
      .references(() => tenders.id, { onDelete: 'cascade' }),
    locale: text('locale').notNull(),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    excerpt: text('excerpt'),
    bodyMd: text('body_md'),
    bodyHtml: text('body_html'),
    submissionInstructions: text('submission_instructions'),
  },
  (t) => [primaryKey({ columns: [t.tenderId, t.locale] })],
);
