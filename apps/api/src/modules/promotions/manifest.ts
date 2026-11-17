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
  }),
  publicSettings: (s) => ({ maxPerPage: s.maxPerPage }),
  publicRoutes,
  adminRoutes,
});
