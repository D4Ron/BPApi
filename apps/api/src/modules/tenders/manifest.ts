import { z } from 'zod';
import { defineModule } from '../types.ts';
import adminRoutes from './admin-routes.ts';
import publicRoutes from './public-routes.ts';

export const tendersModule = defineModule({
  key: 'tenders',
  name: "Appels d'offres",
  description:
    "Appels d'offres en lecture seule, avec les instructions de réponse hors ligne (e-mail, lien ou consignes).",
  status: 'available',
  dependsOn: [],
  sectionTypes: ['tenders'],
  settingsSchema: z.object({
    defaultSubmissionEmail: z
      .email()
      .optional()
      .meta({ title: 'E-mail de réponse par défaut', description: "Utilisé si l'appel d'offres n'en précise pas." }),
    showReference: z.boolean().default(true).meta({ title: 'Afficher la référence' }),
  }),
  publicSettings: (s) => ({
    defaultSubmissionEmail: s.defaultSubmissionEmail ?? null,
    showReference: s.showReference,
  }),
  publicRoutes,
  adminRoutes,
});
