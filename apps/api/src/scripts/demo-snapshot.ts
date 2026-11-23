/**
 * Captures the current admin data as a static snapshot for the admin's demo build
 * (apps/admin, `pnpm --filter @kapi/bonplan-admin build:demo`), so it can be shown without a backend.
 *
 * Reads through the real admin API (in-process, with a temporary super-admin session), downloads one
 * WebP per image and each PDF, and rewrites their URLs to bundled files.
 *
 *   node --env-file=../../.env src/scripts/demo-snapshot.ts [admin email]
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { eq, sql } from 'drizzle-orm';
import { buildApp } from '../app.ts';
import { loadConfig } from '../config.ts';
import { sessions, users } from '../db/schema/core.ts';
import { randomToken, sha256 } from '../lib/crypto.ts';
import { sessionCookieName } from '../plugins/access.ts';

const OUT = fileURLToPath(new URL('../../../admin/src/demo/', import.meta.url));
const email = process.argv[2] ?? process.env.SEED_ADMIN_EMAIL ?? 'admin@bonplan.local';

const config = loadConfig();
const app = await buildApp({ config, logger: false });
await app.ready();
const { db } = app.ctx;

const [admin] = await db.select().from(users).where(sql`lower(${users.email}) = ${email.toLowerCase()}`);
if (!admin || admin.role !== 'super_admin') throw new Error(`no super admin ${email}`);
const token = randomToken();
await db.insert(sessions).values({
  id: sha256(token),
  userId: admin.id,
  csrfToken: randomToken(),
  expiresAt: new Date(Date.now() + 10 * 60_000),
});
const cookie = `${sessionCookieName(config.COOKIE_SECURE)}=${token}`;

async function get<T>(path: string): Promise<T> {
  const res = await app.inject({ url: `/v1/admin${path}`, headers: { cookie } });
  if (res.statusCode !== 200) throw new Error(`GET ${path}: ${res.statusCode} ${res.body}`);
  return res.json() as T;
}

type Asset = {
  id: string;
  mime: string;
  url: string | null;
  variants: { format: string; width: number; url: string }[];
};
type WithId = { id: string };

try {
  const sites = await get<WithId[]>('/sites');
  const sections = Object.fromEntries(
    await Promise.all(sites.map(async (s) => [s.id, await get<unknown[]>(`/sites/${s.id}/sections`)] as const)),
  );
  const snapshot = {
    takenAt: new Date().toISOString(),
    sites,
    sections,
    modules: await get<unknown[]>('/modules'),
    promotions: (await get<{ items: unknown[] }>('/promotions?limit=200')).items,
    articles: (await get<{ items: unknown[] }>('/articles?limit=200')).items,
    users: await get<unknown[]>('/users'),
    // Old rows about tenders (removed from the product) would show unlabelled in the demo.
    audit: (await get<{ items: { targetType: string }[] }>('/audit?limit=60')).items.filter(
      (a) => a.targetType !== 'tender',
    ),
  };

  // One bundled file per asset: the largest WebP up to 960 px (or the PDF itself).
  await rm(`${OUT}assets`, { recursive: true, force: true });
  await mkdir(`${OUT}assets`, { recursive: true });
  const seen = new Map<string, string>();
  async function bundle(a: Asset | null | undefined) {
    if (!a) return;
    let file = seen.get(a.id);
    if (!file) {
      const pick =
        a.mime === 'application/pdf'
          ? a.url
          : ([...a.variants].filter((v) => v.format === 'webp' && v.width <= 960).sort((x, y) => y.width - x.width)[0]
              ?.url ?? a.url);
      if (!pick) return;
      const res = await fetch(pick);
      if (!res.ok) throw new Error(`download ${pick}: ${res.status}`);
      file = `${a.id}.${a.mime === 'application/pdf' ? 'pdf' : 'webp'}`;
      await writeFile(`${OUT}assets/${file}`, Buffer.from(await res.arrayBuffer()));
      seen.set(a.id, file);
    }
    const local = `demo-asset:${file}`;
    a.url = local;
    for (const v of a.variants) v.url = local;
  }
  for (const p of snapshot.promotions as { image: Asset | null }[]) await bundle(p.image);
  for (const a of snapshot.articles as { cover: Asset | null }[]) await bundle(a.cover);

  // Site logos (branding) come as a plain URL; bundle them the same way.
  for (const s of snapshot.sites as unknown as { slug: string; branding: { logoUrl: string | null } }[]) {
    if (!s.branding.logoUrl) continue;
    const res = await fetch(s.branding.logoUrl);
    if (!res.ok) throw new Error(`download ${s.branding.logoUrl}: ${res.status}`);
    const file = `site-${s.slug}.webp`;
    await writeFile(`${OUT}assets/${file}`, Buffer.from(await res.arrayBuffer()));
    s.branding.logoUrl = `demo-asset:${file}`;
    seen.set(`site:${s.slug}`, file);
  }

  await writeFile(`${OUT}snapshot.json`, `${JSON.stringify(snapshot, null, 1)}\n`);
  console.log(
    `snapshot: ${sites.length} sites, ${snapshot.promotions.length} promotions, ${snapshot.articles.length} articles, ${seen.size} files`,
  );
} finally {
  await db.delete(sessions).where(eq(sessions.id, sha256(token)));
  await app.close();
}
