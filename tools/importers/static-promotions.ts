/**
 * Phase 2: the shared ZenCard poster set (hard-coded today in Diwa, Zener reference, Daba and Kapi)
 * becomes one set of promotions, placed on each of those sites. Titles in fr/en/pt come from Diwa's
 * messages files (CLAUDE.md §4.4, importer mapping). Diwa's "Excel RH" tip becomes a card on every
 * listed site. Re-running with more sites places the existing set on the new ones.
 *
 *   node --env-file=.env tools/importers/static-promotions.ts --diwa "../Diwa Industries/web" [--dry-run]
 *     [--sites diwa,zener,daba,kapi,oseor,pgs,pls,trfs,jcem,bonici,atogo,diwa-intl]
 */
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import { promotions, promotionTranslations } from '../../apps/api/src/modules/promotions/schema.ts';
import { arg, dryRun, openImport, renderMarkdown, slugify } from './lib.ts';

// Order and files as in Diwa's src/components/BonsPlans.tsx.
const POSTERS = [
  ['p1', 'zencard_pub2.jpg'],
  ['p2', 'zencard_pub3.jpg'],
  ['p3', 'zencard_pub5.jpg'],
  ['p4', 'zencard_pub6.jpg'],
  ['p5', 'zencard_pub7.jpg'],
  ['p6', 'zencard_pub5b.jpg'],
  ['p7', 'zencard_pub6b.jpg'],
  ['p8', 'zencard_product.jpg'],
] as const;

type Messages = {
  bonsPlans: {
    badge: string;
    posters: Record<string, string>;
    tipBadge: string;
    tipTitle: string;
    tipBody: string;
    tipLink: string;
  };
};

const diwaDir = resolve(arg('diwa') ?? '../Diwa Industries/web');
const siteSlugs = (arg('sites') ?? 'diwa,zener,daba,kapi,oseor,pgs,pls,trfs,jcem,bonici,atogo,diwa-intl').split(',');
const imp = await openImport('diwa-static');

const locales = ['fr', 'en', 'pt'] as const;
const messages = Object.fromEntries(
  await Promise.all(
    locales.map(async (l) => [
      l,
      JSON.parse(await readFile(join(diwaDir, 'messages', `${l}.json`), 'utf8')) as Messages,
    ]),
  ),
) as Record<(typeof locales)[number], Messages>;

const targets = await Promise.all(
  siteSlugs.map(async (slug) => {
    const s = await imp.site(slug);
    return { siteId: s.id, sectionId: (await imp.section(s.id, 'promotions')).id };
  }),
);

for (const [i, [key, file]] of POSTERS.entries()) {
  const existing = await imp.legacy('promotion', key);
  if (existing) {
    // Already imported: only place it on sites added since (e.g. --sites …,oseor,pgs).
    if (!dryRun) {
      await imp.place(
        imp.db,
        'promotion',
        existing,
        targets.map((t) => ({ ...t, position: (i + 1) * 10 })),
      );
    }
    imp.stats.skipped++;
    continue;
  }
  const imageAssetId = await imp.file(join(diwaDir, 'public', 'images', 'bons-plans', file), 'image');
  const trs = locales
    .map((l) => ({ locale: l, title: messages[l].bonsPlans.posters[key], badge: messages[l].bonsPlans.badge }))
    .filter((t): t is { locale: (typeof locales)[number]; title: string; badge: string } => !!t.title);
  imp.log(`poster ${key}: ${trs.find((t) => t.locale === 'fr')?.title} → ${siteSlugs.join(', ')}`);
  if (dryRun) {
    imp.stats.created++;
    continue;
  }
  await imp.db.transaction(async (tx) => {
    const [p] = await tx
      .insert(promotions)
      .values({ kind: 'poster', status: 'published', publishAt: new Date(), imageAssetId, source: 'admin' })
      .returning();
    await tx.insert(promotionTranslations).values(
      trs.map((t) => ({
        promotionId: p!.id,
        locale: t.locale,
        title: t.title,
        slug: slugify(t.title),
        badge: t.badge,
      })),
    );
    await imp.place(
      tx,
      'promotion',
      p!.id,
      targets.map((t) => ({ ...t, position: (i + 1) * 10 })),
    );
    await imp.remember(tx, 'promotion', key, p!.id);
  });
  imp.stats.created++;
}

// The "tip" card (Formation gratuite Excel RH), after the posters on every site, as on Kapi's page.
// It links to the article on Kapi's site, as PLS already does.
const TIP_URL = 'https://kapiconsult.tg/articles/formation-gratuite-maitrisez-excel-pour-les-rh-69b2408f8940d';
const tipPlacements = targets.map((t) => ({ ...t, position: (POSTERS.length + 1) * 10 }));
const existingTip = await imp.legacy('promotion', 'tip');
if (existingTip) {
  if (!dryRun) {
    await imp.place(imp.db, 'promotion', existingTip, tipPlacements);
    // Fill the link only if nobody set one in the admin yet.
    await imp.db
      .update(promotions)
      .set({ ctaUrl: TIP_URL, updatedAt: new Date() })
      .where(and(eq(promotions.id, existingTip), isNull(promotions.ctaUrl)));
  }
  imp.stats.skipped++;
} else if (!dryRun) {
  await imp.db.transaction(async (tx) => {
    const [p] = await tx
      .insert(promotions)
      .values({
        kind: 'card',
        icon: 'graduation-cap',
        status: 'published',
        publishAt: new Date(),
        ctaUrl: TIP_URL,
        source: 'admin',
      })
      .returning();
    await tx.insert(promotionTranslations).values(
      locales.map((l) => {
        const m = messages[l].bonsPlans;
        return {
          promotionId: p!.id,
          locale: l,
          title: m.tipTitle,
          slug: slugify(m.tipTitle),
          excerpt: m.tipBody,
          bodyMd: m.tipBody,
          bodyHtml: renderMarkdown(m.tipBody),
          badge: m.tipBadge,
          ctaLabel: m.tipLink,
        };
      }),
    );
    await imp.place(tx, 'promotion', p!.id, tipPlacements);
    await imp.remember(tx, 'promotion', 'tip', p!.id);
  });
  imp.stats.created++;
} else {
  imp.stats.created++;
}

await imp.close();
