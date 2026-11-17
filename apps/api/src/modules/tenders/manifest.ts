import { z } from 'zod';
import { defineModule } from '../types.ts';

/**
 * Tables exist (./schema.ts). Routes and admin pages arrive in rollout phase 3;
 * flip `status` to `available` when they ship.
 */
export const tendersModule = defineModule({
  key: 'tenders',
  name: "Appels d'offres",
  description:
    "Appels d'offres en lecture seule, avec les instructions de réponse hors ligne (e-mail, lien ou consignes).",
  status: 'planned',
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
});
