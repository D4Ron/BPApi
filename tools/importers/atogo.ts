/**
 * Phase 3: atogo's news and tenders (raw pg tables `news`, `tenders`). Files are read from atogo's
 * STORAGE_DIR (`<bucket>/<name>`, served as `/api/files/<bucket>/<name>`).
 *
 * Mapping (CLAUDE.md §4.4): status published/draft is kept; `deadline` is free text ('Ouvert' by
 * default) and becomes a timestamptz, or null when it is 'Ouvert' or unparseable. Every unparseable
 * value is printed for review. Tender responses stay in atogo until `tender-responses` is built.
 *
 *   node --env-file=.env tools/importers/atogo.ts --db postgres://… --storage /path/to/storage [--dry-run]
 */
import { join, resolve } from 'node:path';
import pg from 'pg';
import { articles, articleTranslations } from '../../apps/api/src/modules/articles/schema.ts';
import { tenders, tenderTranslations } from '../../apps/api/src/modules/tenders/schema.ts';
import { parseDeadline } from './deadline.ts';
import { arg, dryRun, excerptOf, openImport, renderMarkdown, slugify, toMarkdown } from './lib.ts';

const dbUrl = arg('db') ?? process.env.ATOGO_DATABASE_URL;
if (!dbUrl) throw new Error('--db (or ATOGO_DATABASE_URL) is required');
const storageDir = resolve(arg('storage') ?? '../atogo-site/storage');

const imp = await openImport('atogo');
const src = new pg.Client({ connectionString: dbUrl });
await src.connect();

const atogo = await imp.site('atogo');
const newsSection = await imp.section(atogo.id, 'articles');
const tenderSection = await imp.section(atogo.id, 'tenders');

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

/* ---------- Tenders ---------- */
const rows = await src.query<{
  id: string;
  ref: string;
  title: string;
  description: string;
  deadline: string;
  document_url: string | null;
  status: 'draft' | 'published';
  created_at: Date;
}>('select id, ref, title, description, deadline, document_url, status, created_at from tenders order by created_at');
imp.log(`${rows.rowCount} tenders`);

for (const t of rows.rows) {
  if (await imp.legacy('tender', t.id)) {
    imp.stats.skipped++;
    continue;
  }
  const deadline = parseDeadline(t.deadline, (m) => imp.warn(`tender ${t.ref}: ${m}`));
  const docId = t.document_url ? await imp.file(localFile(t.document_url) ?? '', 'document') : null;
  const bodyMd = toMarkdown(t.description);
  if (dryRun) {
    imp.stats.created++;
    continue;
  }
  await imp.db.transaction(async (tx) => {
    const [row] = await tx
      .insert(tenders)
      .values({
        status: t.status,
        publishAt: t.status === 'published' ? t.created_at : null,
        ownerSiteId: atogo.id,
        reference: t.ref,
        deadline,
        phase: 'open', // reads show it as evaluating once a parsed deadline has passed
        documentAssetIds: docId ? [docId] : [],
        source: 'admin',
        createdAt: t.created_at,
      })
      .returning();
    await tx.insert(tenderTranslations).values({
      tenderId: row!.id,
      locale: 'fr',
      title: t.title,
      slug: slugify(t.title),
      excerpt: excerptOf(bodyMd),
      bodyMd,
      bodyHtml: renderMarkdown(bodyMd),
    });
    await imp.place(tx, 'tender', row!.id, [{ siteId: atogo.id, sectionId: tenderSection.id, position: 0 }]);
    await imp.remember(tx, 'tender', t.id, row!.id);
  });
  imp.stats.created++;
}

await src.end();
await imp.close();
