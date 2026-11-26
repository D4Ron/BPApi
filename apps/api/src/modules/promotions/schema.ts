import { sql } from 'drizzle-orm';
import { boolean, check, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import { contentCoreColumns, contentCoreConstraints } from '../../db/schema/content.ts';
import { assets } from '../../db/schema/core.ts';

export const promotions = pgTable(
  'promotions',
  {
    ...contentCoreColumns(),
    kind: text('kind', { enum: ['poster', 'card'] }).notNull(),
    imageAssetId: uuid('image_asset_id').references(() => assets.id, { onDelete: 'set null' }),
    ctaUrl: text('cta_url'),
    /** Card icon name, e.g. Zener's `gift`, `users-plus`, `tag`. */
    icon: text('icon'),
    featured: boolean('featured').notNull().default(false),
  },
  (t) => [
    ...contentCoreConstraints('promotions', t),
    check('promotions_kind_check', sql`${t.kind} IN ('poster', 'card')`),
  ],
);

export const promotionTranslations = pgTable(
  'promotion_translations',
  {
    promotionId: uuid('promotion_id')
      .notNull()
      .references(() => promotions.id, { onDelete: 'cascade' }),
    locale: text('locale').notNull(),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    excerpt: text('excerpt'),
    bodyMd: text('body_md'),
    /** Rendered from bodyMd on write: markdown-it (html:false) + sanitize-html allowlist. */
    bodyHtml: text('body_html'),
    ctaLabel: text('cta_label'),
    badge: text('badge'),
    /** A poster in this language (its text is part of the image); null = the promotion's image. */
    imageAssetId: uuid('image_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  },
  (t) => [primaryKey({ columns: [t.promotionId, t.locale] })],
);
