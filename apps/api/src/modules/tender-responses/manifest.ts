import { z } from 'zod';
import { defineModule } from '../types.ts';

/** Planned (CLAUDE.md §4.4). Listed so the central team can see it exists and ask for it. */
export const tenderResponsesModule = defineModule({
  key: 'tender-responses',
  name: "Réponses aux appels d'offres",
  description:
    'Formulaire de réponse en ligne : dossier .zip et proforma, analyse antivirus, notification des destinataires, durée de conservation.',
  status: 'planned',
  dependsOn: ['tenders'],
  sectionTypes: [],
  settingsSchema: z.object({
    recipients: z.enum(['central', 'issuer', 'both']).default('both').meta({ title: 'Destinataires des réponses' }),
    retentionMonths: z
      .number()
      .int()
      .min(1)
      .max(120)
      .default(24)
      .meta({ title: 'Conservation (mois après la date limite)' }),
    captchaRequired: z.boolean().default(true).meta({ title: 'Captcha obligatoire' }),
    rateLimitPer10Min: z.number().int().min(1).max(100).default(5).meta({ title: 'Réponses max. par IP / 10 min' }),
  }),
  publicSettings: (s) => ({ captchaRequired: s.captchaRequired }),
});
