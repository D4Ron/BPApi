/**
 * Phase 3: atogo's news (raw pg table `news`). Files are read from atogo's
 * STORAGE_DIR (`<bucket>/<name>`, served as `/api/files/<bucket>/<name>`).
 *
 * Mapping (CLAUDE.md §4.4): status published/draft is kept.
 *
 *   node --env-file=.env tools/importers/atogo.ts --db postgres://… --storage /path/to/storage [--dry-run]
 */
import { join, resolve } from 'node:path';
import pg from 'pg';
import { articles, articleTranslations } from '../../apps/api/src/modules/articles/schema.ts';
import { arg, dryRun, excerptOf, openImport, renderMarkdown, slugify, toMarkdown } from './lib.ts';

const dbUrl = arg('db') ?? process.env.ATOGO_DATABASE_URL;
if (!dbUrl) throw new Error('--db (or ATOGO_DATABASE_URL) is required');
const storageDir = resolve(arg('storage') ?? '../atogo-site/storage');

const imp = await openImport('atogo');
const src = new pg.Client({ connectionString: dbUrl });
await src.connect();

const atogo = await imp.site('atogo');
const newsSection = await imp.section(atogo.id, 'articles');

/** `/api/files/<bucket>/<name>` (or a bare `<bucket>/<name>`) → a path under STORAGE_DIR. */
function localFile(url: string | null): string | null {
  if (!url) return null;
  const m = /(?:\/api\/files\/)?([a-z-]+)\/([^/?#]+)$/.exec(url);
  return m ? join(storageDir, m[1]!, decodeURIComponent(m[2]!)) : null;
}

/* ---------- News ---------- */
const news = await src.query<{
  id: string;
  title: string;
  excerpt: string;
  content: string;
  image_url: string | null;
  status: 'draft' | 'published';
  published_at: Date | null;
  created_at: Date;
}>('select id, title, excerpt, content, image_url, status, published_at, created_at from news order by created_at');
imp.log(`${news.rowCount} news`);

for (const n of news.rows) {
  if (await imp.legacy('article', n.id)) {
    imp.stats.skipped++;
    continue;
  }
  const coverAssetId = n.image_url ? await imp.file(localFile(n.image_url) ?? '', 'image') : null;
  const bodyMd = toMarkdown(n.content);
  if (dryRun) {
    imp.stats.created++;
    continue;
  }
  await imp.db.transaction(async (tx) => {
    const [a] = await tx
      .insert(articles)
      .values({
        status: n.status,
        publishAt: n.published_at ?? (n.status === 'published' ? n.created_at : null),
        coverAssetId,
        source: 'admin',
        createdAt: n.created_at,
      })
      .returning();
    await tx.insert(articleTranslations).values({
      articleId: a!.id,
      locale: 'fr',
      title: n.title,
      slug: `${slugify(n.title, 80)}-${n.id.slice(0, 8)}`,
      excerpt: n.excerpt || excerptOf(bodyMd),
      bodyMd,
      bodyHtml: renderMarkdown(bodyMd),
    });
    await imp.place(tx, 'article', a!.id, [{ siteId: atogo.id, sectionId: newsSection.id, position: 0 }]);
    await imp.remember(tx, 'article', n.id, a!.id);
  });
  imp.stats.created++;
}

await src.end();
await imp.close();
