import { z } from 'zod';
import { defineModule } from '../types.ts';

/**
 * Tables exist (./schema.ts). Routes, admin pages and ingestion arrive in rollout phases 3–4;
 * flip `status` to `available` when they ship.
 */
export const articlesModule = defineModule({
  key: 'articles',
  name: 'Actualités',
  description:
    "Articles d'actualité publiés sur un ou plusieurs sites, avec l'API d'ingestion pour les sites partenaires.",
  status: 'planned',
  dependsOn: [],
  sectionTypes: ['articles'],
  settingsSchema: z.object({
    showAuthor: z.boolean().default(true).meta({ title: "Afficher l'auteur" }),
  }),
  publicSettings: (s) => ({ showAuthor: s.showAuthor }),
});
