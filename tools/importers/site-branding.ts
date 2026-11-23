/**
 * Sets each site's branding (logo + colours) used by the admin's site cards and preview.
 * Logos come from the OSEOR group site (https://oseor.tg, "partners"), saved in ./branding/;
 * colours come from each site's own theme (or its logo when it has no repo here).
 * Idempotent: re-uploading the same logo reuses the stored asset. Change anything later in the
 * admin (Sites → the site → Réglages du site).
 *
 *   node --env-file=.env tools/importers/site-branding.ts [--dry-run]
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { sites } from '../../apps/api/src/db/schema/core.ts';
import { dryRun, openImport } from './lib.ts';

const DIR = fileURLToPath(new URL('./branding/', import.meta.url));

const BRANDING: Record<string, { color: string; accent: string; source: string }> = {
  kapi: { color: '#2e3192', accent: '#f8e05a', source: 'logo grid blue, Kapi yellow' },
  diwa: { color: '#5d5b9d', accent: '#1a1a3d', source: 'Diwa web theme (indigo, navy)' },
  zener: { color: '#1b60ad', accent: '#8dc63f', source: 'Zener reference theme, logo green' },
  daba: { color: '#42b649', accent: '#244a9b', source: 'Daba tailwind config (green, blue)' },
  bonici: { color: '#c3102f', accent: '#1a1a1a', source: 'Bonici SCSS (primary red, dark)' },
  atogo: { color: '#1e9fe8', accent: '#1a3a8f', source: 'atogo theme (brand primary, dark)' },
  oseor: { color: '#036eb1', accent: '#ae151e', source: 'OSEOR tailwind config (brand blue, red)' },
  pgs: { color: '#ff7a1a', accent: '#131317', source: 'PGS theme (flame, navy)' },
  pls: { color: '#0000f7', accent: '#0b1020', source: 'PLS styles (electric blue, navy)' },
  trfs: { color: '#008000', accent: '#ff8c00', source: 'TRFS styles (green, orange)' },
  jcem: { color: '#6b1214', accent: '#1f1f1f', source: 'JCEM logo (maroon, black)' },
  'diwa-intl': { color: '#73020d', accent: '#116bab', source: 'Diwa International tokens (logo red, logo blue)' },
};

const imp = await openImport('site-branding');
for (const [slug, b] of Object.entries(BRANDING)) {
  const site = await imp.site(slug).catch(() => null);
  if (!site) {
    imp.warn(`site "${slug}" not found, skipped`);
    continue;
  }
  const logoAssetId = await imp.file(join(DIR, `${slug}.png`), 'image');
  imp.log(`${slug}: ${b.color} / ${b.accent} (${b.source})${logoAssetId ? ', logo' : ', no logo'}`);
  if (dryRun) continue;
  await imp.db
    .update(sites)
    .set({ brandColor: b.color, brandAccent: b.accent, logoAssetId, updatedAt: new Date() })
    .where(eq(sites.id, site.id));
  imp.stats.created++;
}
await imp.close();
