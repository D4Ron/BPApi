/** Tables for the `articles` module. Read API and admin CRUD arrive in rollout phase 3. */
import { pgTable, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { contentCoreColumns, contentCoreConstraints } from '../../db/schema/content.ts';
import { assets } from '../../db/schema/core.ts';

export const articles = pgTable(
  'articles',
  {
    ...contentCoreColumns(),
    coverAssetId: uuid('cover_asset_id').references(() => assets.id, { onDelete: 'set null' }),
    author: text('author'),
  },
  (t) => [...contentCoreConstraints('articles', t)],
);

export const articleTranslations = pgTable(
  'article_translations',
  {
    articleId: uuid('article_id')
      .notNull()
      .references(() => articles.id, { onDelete: 'cascade' }),
    locale: text('locale').notNull(),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    excerpt: text('excerpt'),
    bodyMd: text('body_md'),
    bodyHtml: text('body_html'),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.locale] }),
    uniqueIndex('article_translations_locale_slug_key').on(t.locale, t.slug),
  ],
);
