/**
 * Phase 3: Bonici's news (Prisma `NewsPost`) from its Postgres database.
 * Files: `public/...` paths live under Bonici's UPLOAD_DIR; `/images/...` paths are seeded files in
 * Bonici's `public/` folder.
 *
 * Status mapping (CLAUDE.md §4.4): NewsPost.isPublished → published / draft.
 *
 *   node --env-file=.env tools/importers/bonici.ts --db postgres://… --uploads /path/to/uploads
 *     [--web ../Bonici/web] [--dry-run]
 */
import { join, resolve } from 'node:path';
import pg from 'pg';
import { articles, articleTranslations } from '../../apps/api/src/modules/articles/schema.ts';
import { arg, dryRun, excerptOf, openImport, renderMarkdown, slugify, toMarkdown } from './lib.ts';

const dbUrl = arg('db') ?? process.env.BONICI_DATABASE_URL;
if (!dbUrl) throw new Error('--db (or BONICI_DATABASE_URL) is required');
const webDir = resolve(arg('web') ?? '../Bonici/web');
const uploadsDir = resolve(arg('uploads') ?? join(webDir, 'uploads'));

const imp = await openImport('bonici');
const src = new pg.Client({ connectionString: dbUrl });
await src.connect();

const bonici = await imp.site('bonici');
const newsSection = await imp.section(bonici.id, 'articles');

const localFile = (p: string | null) =>
  !p ? null : p.startsWith('public/') ? join(uploadsDir, p) : p.startsWith('/') ? join(webDir, 'public', p) : null;

/* ---------- News ---------- */
const news = await src.query<{
  id: number;
  title: string;
  body: string;
  image: string | null;
  author: string;
  isPublished: boolean;
  publishedAt: Date;
  updatedAt: Date;
}>('select id, title, body, image, author, "isPublished", "publishedAt", "updatedAt" from "NewsPost" order by id');
imp.log(`${news.rowCount} news posts`);

for (const n of news.rows) {
  if (await imp.legacy('article', String(n.id))) {
    imp.stats.skipped++;
    continue;
  }
  const coverAssetId = n.image ? await imp.file(localFile(n.image) ?? '', 'image') : null;
  const bodyMd = toMarkdown(n.body);
  if (dryRun) {
    imp.stats.created++;
    continue;
  }
  await imp.db.transaction(async (tx) => {
    const [a] = await tx
      .insert(articles)
      .values({
        status: n.isPublished ? 'published' : 'draft',
        publishAt: n.publishedAt,
        author: n.author || null,
        coverAssetId,
        source: 'admin',
        createdAt: n.publishedAt,
        updatedAt: n.updatedAt,
      })
      .returning();
    await tx.insert(articleTranslations).values({
      articleId: a!.id,
      locale: 'fr',
      title: n.title,
      // Keep the old numeric id in the slug: unique, and a redirect can map it back.
      slug: `${slugify(n.title, 80)}-${n.id}`,
      excerpt: excerptOf(bodyMd),
      bodyMd,
      bodyHtml: renderMarkdown(bodyMd),
    });
    await imp.place(tx, 'article', a!.id, [{ siteId: bonici.id, sectionId: newsSection.id, position: 0 }]);
    await imp.remember(tx, 'article', String(n.id), a!.id);
  });
  imp.stats.created++;
}

await src.end();
await imp.close();
