import argon2 from 'argon2';
import { sql } from 'drizzle-orm';
import { generate, generateSecret } from 'otplib';
import { inject } from 'vitest';
import { type App, buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import type { AppContext } from '../src/context.ts';
import { apiKeys, sections, sessions, siteModules, sites, userSites, users } from '../src/db/schema/core.ts';
import { randomToken, sha256 } from '../src/lib/crypto.ts';
import { NoopJobs } from '../src/lib/jobs.ts';
import { generateApiKey } from '../src/routes/admin/keys.ts';

export async function makeApp(opts: { av?: AppContext['av'] } = {}): Promise<{ app: App; jobs: NoopJobs }> {
  const config = loadConfig(inject('testEnv'));
  const jobs = new NoopJobs();
  const app = await buildApp({ config, jobs, logger: false, ...opts });
  await app.ready();
  return { app, jobs };
}

export async function resetDb(app: App) {
  await app.ctx.db.execute(sql`
    TRUNCATE sites, users, sessions, api_keys, site_modules, sections, assets, content_placements,
      audit_log, webhook_deliveries, promotions, promotion_translations, articles, tenders, legacy_ids CASCADE`);
  app.ctx.sites.invalidate();
}

let n = 0;
export async function createSite(app: App, over: Partial<typeof sites.$inferInsert> & { promotions?: boolean } = {}) {
  const { promotions = true, ...rest } = over;
  n += 1;
  const [site] = await app.ctx.db
    .insert(sites)
    .values({
      slug: `site${n}`,
      name: `Site ${n}`,
      locales: ['fr', 'en'],
      allowedOrigins: [`https://site${n}.test`],
      ...rest,
    })
    .returning();
  if (promotions) {
    await app.ctx.db.insert(siteModules).values({ siteId: site!.id, moduleKey: 'promotions', enabled: true });
  }
  const [section] = promotions
    ? await app.ctx.db
        .insert(sections)
        .values({ siteId: site!.id, slug: 'bons-plans', type: 'promotions', titles: { fr: 'Bons plans', en: 'Deals' } })
        .returning()
    : [];
  return { site: site!, section };
}

/** Turns a module on for a site and gives it a section of the matching type. */
export async function addModuleSection(
  app: App,
  siteId: string,
  moduleKey: 'articles' | 'tenders',
  slug = moduleKey === 'articles' ? 'actualites' : 'appels-offres',
) {
  await app.ctx.db.insert(siteModules).values({ siteId, moduleKey, enabled: true }).onConflictDoNothing();
  const [section] = await app.ctx.db
    .insert(sections)
    .values({ siteId, slug, type: moduleKey, titles: { fr: slug } })
    .returning();
  return section!;
}

export async function createKey(
  app: App,
  siteId: string,
  type: 'publishable' | 'secret' = 'publishable',
  scopes: string[] = [],
) {
  const k = generateApiKey(type);
  const [row] = await app.ctx.db
    .insert(apiKeys)
    .values({ siteId, name: 'test', type, prefix: k.prefix, keyHash: k.hash, scopes })
    .returning();
  return { key: k.secret, row: row! };
}

export const PASSWORD = 'correct-horse-battery-staple';
const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id, memoryCost: 4096, timeCost: 2 });

/** Creates a user and a session directly (no login round-trip, so rate limits stay out of the way). */
export async function createUser(
  app: App,
  role: 'super_admin' | 'editor',
  opts: { siteIds?: string[]; totp?: boolean; email?: string } = {},
) {
  n += 1;
  const totpSecret = generateSecret();
  const withTotp = opts.totp ?? role === 'super_admin';
  const [u] = await app.ctx.db
    .insert(users)
    .values({
      email: opts.email ?? `user${n}@example.test`,
      role,
      passwordHash,
      ...(withTotp ? { totpSecretEnc: app.ctx.box.seal(totpSecret), totpEnabledAt: new Date() } : {}),
    })
    .returning();
  if (opts.siteIds?.length) {
    await app.ctx.db.insert(userSites).values(opts.siteIds.map((siteId) => ({ userId: u!.id, siteId })));
  }
  const token = randomToken();
  const csrf = randomToken(24);
  await app.ctx.db
    .insert(sessions)
    .values({ id: sha256(token), userId: u!.id, csrfToken: csrf, expiresAt: new Date(Date.now() + 3600_000) });
  const cookie = `bp_session=${token}`;
  return {
    user: u!,
    totpSecret,
    totp: () => generate({ secret: totpSecret }),
    /** Headers for safe (GET) requests. */
    get: { cookie },
    /** Headers for mutating requests (cookie + CSRF). */
    write: { cookie, 'x-csrf-token': csrf },
  };
}

export const tinyPng = async () => {
  const sharp = (await import('sharp')).default;
  return sharp({ create: { width: 1200, height: 800, channels: 3, background: '#d81b60' } })
    .png()
    .withMetadata({ exif: { IFD0: { Copyright: 'secret-gps-bearing-exif' } } })
    .toBuffer();
};

export function multipart(field: string, filename: string, contentType: string, body: Buffer) {
  const boundary = `----bonplan${Math.random().toString(16).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { payload: Buffer.concat([head, body, tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}
