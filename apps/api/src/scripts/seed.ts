/**
 * Idempotent seed: the group's sites, their Bon Plan sections and modules, and a first super
 * admin from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD. Existing rows are left as they are.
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

type SectionSeed = { slug: string; type: 'promotions' | 'articles'; titles: Record<string, string> };
type SeedSite = {
  slug: string;
  name: string;
  locales: string[];
  routeBase: string;
  sections: SectionSeed[];
  /** Modules seeded switched off (a super admin turns them on in Modules). */
  off?: string[];
};

const BONS_PLANS: SectionSeed = {
  slug: 'bons-plans',
  type: 'promotions',
  titles: { fr: 'Bons plans', en: 'Deals', pt: 'Boas ofertas' },
};
const ACTUALITES: SectionSeed = { slug: 'actualites', type: 'articles', titles: { fr: 'Actualités', en: 'News' } };

// Section slugs match each site's current URLs (routeBase + slug), so links keep working.
const SITES: SeedSite[] = [
  { slug: 'kapi', name: 'Kapi Consult', locales: ['fr'], routeBase: '/bons-plans', sections: [BONS_PLANS] },
  {
    slug: 'diwa',
    name: 'Diwa Industries',
    locales: ['fr', 'en', 'pt'],
    routeBase: '/bons-plans',
    sections: [BONS_PLANS],
  },
  { slug: 'zener', name: 'Zener', locales: ['fr'], routeBase: '/bons-plans', sections: [BONS_PLANS] },
  {
    slug: 'daba',
    name: 'Daba',
    locales: ['fr'],
    routeBase: '/',
    sections: [BONS_PLANS, ACTUALITES],
  },
  {
    slug: 'bonici',
    name: 'Bonici',
    locales: ['fr'],
    routeBase: '/bon-plan',
    sections: [BONS_PLANS, ACTUALITES],
    // News stay in Bonici's own database until imported (tools/importers/bonici.ts).
    off: ['articles'],
  },
  {
    slug: 'atogo',
    name: 'atogo',
    locales: ['fr', 'en'],
    routeBase: '/',
    sections: [BONS_PLANS, ACTUALITES],
    // News stay in atogo's own database until imported (tools/importers/atogo.ts).
    off: ['articles'],
  },
  // Group sites added on 2026-11-23; each has a "Bons Plans & ZenCard" page modelled on Kapi's.
  { slug: 'oseor', name: 'OSEOR', locales: ['fr', 'en', 'pt'], routeBase: '/bon-plan', sections: [BONS_PLANS] },
  { slug: 'pgs', name: 'PGS', locales: ['fr'], routeBase: '/bon-plan', sections: [BONS_PLANS] },
  { slug: 'pls', name: 'PLS', locales: ['fr'], routeBase: '/#/bon-plan', sections: [BONS_PLANS] },
  { slug: 'trfs', name: 'TRFS', locales: ['fr'], routeBase: '/bon-plan', sections: [BONS_PLANS] },
  { slug: 'jcem', name: 'JCEM Groupe Togo', locales: ['fr'], routeBase: '/bons-plans', sections: [BONS_PLANS] },
  { slug: 'diwa-intl', name: 'Diwa International', locales: ['fr'], routeBase: '/bons-plans', sections: [BONS_PLANS] },
];

for (const s of SITES) {
  const [row] = await db
    .insert(sites)
    .values({ slug: s.slug, name: s.name, locales: s.locales, defaultLocale: 'fr', routeBase: s.routeBase })
    .onConflictDoNothing({ target: sites.slug })
    .returning();
  const site = row ?? (await db.select().from(sites).where(eq(sites.slug, s.slug)))[0]!;
  for (const [i, sec] of s.sections.entries()) {
    // The module key equals the section type for the v1 modules.
    await db
      .insert(siteModules)
      .values({
        siteId: site.id,
        moduleKey: sec.type,
        enabled: !s.off?.includes(sec.type),
        enabledAt: s.off?.includes(sec.type) ? null : new Date(),
      })
      .onConflictDoNothing();
    await db
      .insert(sections)
      .values({ siteId: site.id, slug: sec.slug, type: sec.type, titles: sec.titles, position: i * 10 })
      .onConflictDoNothing();
  }
  console.log(`site ${s.slug}: ${row ? 'created' : 'exists'} (${s.sections.map((x) => x.slug).join(', ')})`);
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
