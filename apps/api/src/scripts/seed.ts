/**
 * Idempotent seed: the group's sites, a default Bon Plan section on the promotion sites with the
 * promotions module enabled, and a first super admin from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD.
 * Run: pnpm db:seed
 */
import argon2 from 'argon2';
import { count, eq } from 'drizzle-orm';
import { createDb } from '../db/client.ts';
import { sections, siteModules, sites, users } from '../db/schema/core.ts';
import { ARGON2_OPTS } from '../routes/admin/auth.ts';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const { db, pool } = createDb(url, 1);

type SeedSite = { slug: string; name: string; locales: string[]; routeBase: string; promotions: boolean };
const SITES: SeedSite[] = [
  { slug: 'kapi', name: 'Kapi Consult', locales: ['fr'], routeBase: '/bons-plans', promotions: true },
  { slug: 'diwa', name: 'Diwa Industries', locales: ['fr', 'en', 'pt'], routeBase: '/bons-plans', promotions: true },
  { slug: 'zener', name: 'Zener', locales: ['fr'], routeBase: '/bons-plans', promotions: true },
  { slug: 'daba', name: 'Daba', locales: ['fr'], routeBase: '/bon-plan', promotions: true },
  { slug: 'bonici', name: 'Bonici', locales: ['fr'], routeBase: '/bon-plan', promotions: false },
  { slug: 'atogo', name: 'atogo', locales: ['fr', 'en'], routeBase: '/bon-plan', promotions: false },
];

for (const s of SITES) {
  const [row] = await db
    .insert(sites)
    .values({ slug: s.slug, name: s.name, locales: s.locales, defaultLocale: 'fr', routeBase: s.routeBase })
    .onConflictDoNothing({ target: sites.slug })
    .returning();
  const site = row ?? (await db.select().from(sites).where(eq(sites.slug, s.slug)))[0]!;
  if (s.promotions) {
    await db
      .insert(siteModules)
      .values({ siteId: site.id, moduleKey: 'promotions', enabled: true, enabledAt: new Date() })
      .onConflictDoNothing();
    await db
      .insert(sections)
      .values({
        siteId: site.id,
        slug: 'bons-plans',
        type: 'promotions',
        titles: { fr: 'Bons plans', en: 'Deals', pt: 'Boas ofertas' },
        position: 0,
      })
      .onConflictDoNothing();
  }
  console.log(`site ${s.slug}: ${row ? 'created' : 'exists'}`);
}

const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(users);
const email = process.env.SEED_ADMIN_EMAIL;
const password = process.env.SEED_ADMIN_PASSWORD;
if (n === 0) {
  if (!email || !password || password.length < 12) {
    console.warn(
      'No users yet: set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (12+ chars) to create the first super admin.',
    );
  } else {
    await db.insert(users).values({
      email: email.toLowerCase(),
      name: 'Super admin',
      role: 'super_admin',
      passwordHash: await argon2.hash(password, ARGON2_OPTS),
    });
    console.log(`super admin ${email} created; enrol TOTP at first login.`);
  }
} else {
  console.log(`${n} user(s) already exist; no admin created.`);
}
await pool.end();
