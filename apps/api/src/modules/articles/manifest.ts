import { z } from 'zod';
import { defineModule } from '../types.ts';
import adminRoutes from './admin-routes.ts';
import publicRoutes from './public-routes.ts';

export const articlesModule = defineModule({
  key: 'articles',
  name: 'Actualités',
  description:
    "Articles d'actualité publiés sur un ou plusieurs sites, avec l'API d'ingestion pour les sites partenaires (relecture avant publication).",
  status: 'available',
  dependsOn: [],
  sectionTypes: ['articles'],
  settingsSchema: z.object({
    showAuthor: z.boolean().default(true).meta({ title: "Afficher l'auteur" }),
  }),
  publicSettings: (s) => ({ showAuthor: s.showAuthor }),
  publicRoutes,
  adminRoutes,
});
