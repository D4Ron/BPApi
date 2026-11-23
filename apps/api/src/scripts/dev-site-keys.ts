/**
 * Local development only: connects consumer sites running on this machine.
 *
 * For each `slug=origin,origin…` argument it adds the origins to the site's CORS allowlist and creates a
 * publishable key named "Développement local", then writes { slug: key } as JSON to --out (keys are
 * shown once, like in the admin). Origins may be empty for sites that read on the server
 * (Next.js, Django), which send no Origin header.
 *
 *   node --env-file=../../.env src/scripts/dev-site-keys.ts --out keys.json kapi=http://localhost:5175 diwa=
 */
import { writeFile } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/client.ts';
import { apiKeys, sites } from '../db/schema/core.ts';
import { generateApiKey } from '../routes/admin/keys.ts';

if (process.env.NODE_ENV === 'production') throw new Error('dev-site-keys is for local development only');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const out = outIdx >= 0 ? args.splice(outIdx, 2)[1] : null;
if (!out) throw new Error('--out <file.json> is required');

const { db, pool } = createDb(url, 1);
const keys: Record<string, string> = {};
for (const arg of args) {
  const [slug = '', list = ''] = arg.split('=');
  const origins = list.split(',').filter(Boolean);
  const [site] = await db.select().from(sites).where(eq(sites.slug, slug));
  if (!site) throw new Error(`site "${slug}" not found: run pnpm db:seed first`);
  const allowed = [...new Set([...site.allowedOrigins, ...origins])];
  await db.update(sites).set({ allowedOrigins: allowed, updatedAt: new Date() }).where(eq(sites.id, site.id));
  const { secret, prefix, hash } = generateApiKey('publishable');
  await db.insert(apiKeys).values({
    siteId: site.id,
    name: 'Développement local',
    type: 'publishable',
    scopes: [],
    prefix,
    keyHash: hash,
  });
  keys[slug] = secret;
  console.log(`${slug}: key ${prefix}…, origins ${allowed.join(' ') || '(server-side only)'}`);
}
await writeFile(out, `${JSON.stringify(keys, null, 2)}\n`, { mode: 0o600 });
console.log(`keys written to ${out}`);
await pool.end();
