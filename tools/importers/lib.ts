/**
 * Shared plumbing for the one-shot importers (rollout phases 2–3).
 *
 * - Idempotent: every imported row is recorded in `legacy_ids` (source, type, old id → new id) and
 *   skipped on the next run. The same table serves redirects from old URLs.
 * - Files go through the API's own upload pipeline (magic bytes, sharp re-encode), so imported
 *   images get the same WebP/AVIF variants and placeholders as admin uploads.
 * - `--dry-run` reads and reports without writing anything.
 *
 * Run from the repo root, with the Bon Plan .env loaded:
 *   node --env-file=.env tools/importers/<source>.ts [--dry-run] …
 */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { and, asc, eq } from 'drizzle-orm';
import { loadConfig } from '../../apps/api/src/config.ts';
import { createDb, type Db } from '../../apps/api/src/db/client.ts';
import {
  assets,
  contentPlacements,
  legacyIds,
  sections,
  siteModules,
  sites,
} from '../../apps/api/src/db/schema/core.ts';
import { renderMarkdown } from '../../apps/api/src/lib/markdown.ts';
import { slugify } from '../../apps/api/src/lib/slug.ts';
import { Storage } from '../../apps/api/src/lib/storage.ts';
import { processUpload, safeOriginalName } from '../../apps/api/src/lib/uploads.ts';

export { renderMarkdown, slugify };

export type ContentType = 'promotion' | 'article';

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}
export const dryRun = process.argv.includes('--dry-run');

export async function openImport(source: string) {
  const config = loadConfig();
  const { db, pool } = createDb(config.DATABASE_URL, 2);
  const storage = new Storage(config);
  const stats = { created: 0, skipped: 0, files: 0, warnings: [] as string[] };
  const log = (msg: string) => console.log(`[${source}] ${msg}`);
  const warn = (msg: string) => {
    stats.warnings.push(msg);
    console.warn(`[${source}] WARN ${msg}`);
  };

  async function legacy(type: ContentType, oldId: string) {
    const [row] = await db
      .select()
      .from(legacyIds)
      .where(and(eq(legacyIds.source, source), eq(legacyIds.contentType, type), eq(legacyIds.oldId, oldId)));
    return row?.newId ?? null;
  }

  async function remember(
    dbx: Db | Parameters<Parameters<Db['transaction']>[0]>[0],
    type: ContentType,
    oldId: string,
    newId: string,
  ) {
    await dbx.insert(legacyIds).values({ source, contentType: type, oldId, newId });
  }

  async function site(slug: string) {
    const [s] = await db.select().from(sites).where(eq(sites.slug, slug));
    if (!s) throw new Error(`site "${slug}" not found: run pnpm db:seed first`);
    return s;
  }

  /** First section of `type` on the site; the module must be on (it is in the seed). */
  async function section(siteId: string, type: 'promotions' | 'articles', slug?: string) {
    const rows = await db
      .select()
      .from(sections)
      .where(and(eq(sections.siteId, siteId), eq(sections.type, type)))
      .orderBy(asc(sections.position));
    const s = slug ? rows.find((r) => r.slug === slug) : rows[0];
    if (!s) throw new Error(`no "${type}" section${slug ? ` "${slug}"` : ''} on site ${siteId}`);
    const moduleKey = type;
    const [m] = await db
      .select()
      .from(siteModules)
      .where(and(eq(siteModules.siteId, siteId), eq(siteModules.moduleKey, moduleKey)));
    if (!m?.enabled) throw new Error(`module "${moduleKey}" is off for site ${siteId}`);
    return s;
  }

  /** Uploads a local file through the API pipeline; reuses an identical file already imported. */
  async function file(path: string, kind: 'image' | 'document'): Promise<string | null> {
    let buf: Buffer;
    try {
      buf = await readFile(path);
    } catch {
      warn(`file not found, skipped: ${path}`);
      return null;
    }
    // No name passed: our own sites' files are trusted on their sniffed content (Zener has a JPEG
    // named .png). The bytes are still sniffed, allow-listed and re-encoded.
    const out = await processUpload(buf, null, { imageBytes: 25 * 1024 * 1024, documentBytes: 50 * 1024 * 1024 }, [
      kind,
    ]).catch((e: Error) => {
      warn(`file rejected (${e.message}): ${path}`);
      return null;
    });
    if (!out) return null;
    const [same] = await db.select({ id: assets.id }).from(assets).where(eq(assets.sha256, out.sha256));
    if (same) return same.id;
    if (dryRun) return 'dry-run-asset';
    const objects = out.kind === 'image' ? out.variants : [{ key: out.main.key, body: out.main.body }];
    for (const o of objects) {
      await storage.put('public', o.key, o.body, out.kind === 'image' ? `image/${o.key.split('.').pop()}` : out.mime);
    }
    const [row] = await db
      .insert(assets)
      .values({
        bucket: 'public',
        key: out.main.key,
        originalName: safeOriginalName(basename(path)),
        mime: out.mime,
        size: out.size,
        sha256: out.sha256,
        width: out.width,
        height: out.height,
        placeholder: out.placeholder,
        variants: out.variants.map(({ body: _b, ...v }) => v),
        scanStatus: 'skipped', // imported by the central team from its own sites
      })
      .returning({ id: assets.id });
    stats.files++;
    return row!.id;
  }

  async function place(
    dbx: Db | Parameters<Parameters<Db['transaction']>[0]>[0],
    type: ContentType,
    contentId: string,
    placements: { siteId: string; sectionId: string; position: number }[],
  ) {
    // Idempotent: a re-run only adds the sections the item is not placed in yet.
    if (placements.length) {
      await dbx
        .insert(contentPlacements)
        .values(placements.map((p) => ({ contentType: type, contentId, ...p })))
        .onConflictDoNothing();
    }
  }

  async function close() {
    log(
      `${dryRun ? '[dry run] ' : ''}created ${stats.created}, skipped ${stats.skipped} (already imported), files ${stats.files}, warnings ${stats.warnings.length}`,
    );
    await pool.end();
  }

  return { db, config, storage, stats, log, warn, legacy, remember, site, section, file, place, close };
}

/** Plain text (or simple HTML from a textarea) to Markdown paragraphs. */
export function toMarkdown(text: string | null | undefined): string | null {
  if (!text) return null;
  const stripped = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
  return stripped || null;
}

export function excerptOf(md: string | null, max = 220): string | null {
  if (!md) return null;
  const flat = md
    .replace(/[#*_>`[\]()!-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat || null;
}
