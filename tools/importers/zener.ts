/**
 * Phase 2: Zener's three "bons plans" cards (Laravel `solutions`, category `bons-plans`) become
 * card promotions on Zener. Reads the front's exported `frontend/data/content.json`, which is
 * generated from the live database, so admin edits made in Laravel are included. Only active rows
 * are exported there; inactive ones (mapped to `archived`) are not visible and are not imported.
 *
 *   node --env-file=.env tools/importers/zener.ts --zener ../Zener/kbs/kbs [--dry-run]
 */
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promotions, promotionTranslations } from '../../apps/api/src/modules/promotions/schema.ts';
import { arg, dryRun, openImport, renderMarkdown, slugify } from './lib.ts';

type Card = { title: string; icon?: string; description?: string; image?: string };

const zenerDir = resolve(arg('zener') ?? '../Zener/kbs/kbs');
const imp = await openImport('zener-solutions');
const content = JSON.parse(await readFile(join(zenerDir, 'frontend', 'data', 'content.json'), 'utf8')) as {
  solutions?: Record<string, Card[]>;
};
const cards = content.solutions?.['bons-plans'] ?? [];
if (!cards.length) imp.warn('no "bons-plans" solutions found in content.json');

const zener = await imp.site('zener');
const section = await imp.section(zener.id, 'promotions');

for (const [i, c] of cards.entries()) {
  const oldId = slugify(c.title); // the export has no ids; the title is stable enough for a one-shot import
  if (await imp.legacy('promotion', oldId)) {
    imp.stats.skipped++;
    continue;
  }
  const imageAssetId = c.image ? await imp.file(join(zenerDir, 'frontend', 'public', c.image), 'image') : null;
  imp.log(`card "${c.title}" (${c.icon ?? 'no icon'})`);
  if (dryRun) {
    imp.stats.created++;
    continue;
  }
  await imp.db.transaction(async (tx) => {
    const [p] = await tx
      .insert(promotions)
      .values({
        kind: 'card',
        icon: c.icon ?? null,
        status: 'published',
        publishAt: new Date(),
        imageAssetId,
        source: 'admin',
      })
      .returning();
    await tx.insert(promotionTranslations).values({
      promotionId: p!.id,
      locale: 'fr',
      title: c.title,
      slug: slugify(c.title),
      excerpt: c.description ?? null,
      bodyMd: c.description ?? null,
      bodyHtml: renderMarkdown(c.description),
    });
    await imp.place(tx, 'promotion', p!.id, [{ siteId: zener.id, sectionId: section.id, position: (i + 1) * 10 }]);
    await imp.remember(tx, 'promotion', oldId, p!.id);
  });
  imp.stats.created++;
}

await imp.close();
