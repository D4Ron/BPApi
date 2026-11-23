import { Pub } from '@kapi/bonplan-contracts';
import { z } from 'zod';
import { defineModule } from '../types.ts';
import adminRoutes from './admin-routes.ts';
import publicRoutes from './public-routes.ts';

export const promotionsModule = defineModule({
  key: 'promotions',
  name: 'Promotions',
  description:
    'Affiches ZenCard, cartes d’offres (fidélité, parrainage, promos saisonnières) et bons plans, publiés une fois sur plusieurs sites.',
  status: 'available',
  dependsOn: [],
  sectionTypes: ['promotions'],
  settingsSchema: z.object({
    maxPerPage: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(24)
      .meta({ title: 'Nombre maximum par page', description: 'Plafond appliqué au paramètre limit.' }),
    // Edited in Sites → the site → "Page Bons Plans" (with a preview), not in the generic form.
    page: Pub.PromotionsPageSettings.prefault({}).meta({ title: 'Mise en page' }),
  }),
  publicSettings: (s) => ({ maxPerPage: s.maxPerPage }),
  publicRoutes,
  adminRoutes,
});

/** The page layout for one language: options, and that language's texts (null = keep the site's). */
export function resolvePage(page: Pub.PromotionsPageSettings, locale: string): Pub.PromotionsPage {
  const t = page.texts[locale] ?? {};
  return {
    showCounter: page.showCounter,
    showZencardButton: page.showZencardButton,
    showCards: page.showCards,
    columns: page.columns,
    texts: Object.fromEntries(Pub.PAGE_TEXT_KEYS.map((k) => [k, t[k]?.trim() || null])) as Pub.PromotionsPage['texts'],
  };
}
