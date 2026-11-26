/**
 * RFC 9457 problem details. Every error leaves the API through `toProblem`, so responses never
 * carry stack traces or SQL. The user-facing `detail` follows `?locale` (French by default).
 */
import type { Problem } from '@kapi/bonplan-contracts';

const messages = {
  bad_request: { fr: 'Requête invalide.', en: 'Invalid request.' },
  validation_failed: { fr: 'Certaines données sont invalides.', en: 'Some fields are invalid.' },
  missing_key: { fr: 'Clé API manquante (en-tête X-BonPlan-Key).', en: 'Missing API key (X-BonPlan-Key header).' },
  invalid_key: { fr: 'Clé API invalide, expirée ou révoquée.', en: 'Invalid, expired or revoked API key.' },
  missing_secret_key: {
    fr: 'Clé secrète manquante (en-tête Authorization: Bearer sk_…).',
    en: 'Missing secret key (Authorization: Bearer sk_… header).',
  },
  insufficient_scope: { fr: "Cette clé n'a pas la portée requise.", en: 'This key lacks the required scope.' },
  infected_file: { fr: "Fichier refusé par l'antivirus.", en: 'File rejected by the antivirus.' },
  translation_unavailable: {
    fr: 'Traduction automatique non configurée (clé DeepL absente).',
    en: 'Machine translation is not configured (no DeepL key).',
  },
  translation_failed: { fr: 'Le service de traduction ne répond pas.', en: 'The translation service failed.' },
  translation_quota: {
    fr: 'Quota mensuel de traduction atteint.',
    en: 'Monthly translation quota reached.',
  },
  av_unavailable: {
    fr: 'Analyse antivirus indisponible, réessayez plus tard.',
    en: 'Antivirus scanning is unavailable, try again later.',
  },
  key_site_mismatch: { fr: "Cette clé n'appartient pas à ce site.", en: 'This key does not belong to this site.' },
  origin_not_allowed: { fr: 'Origine non autorisée pour ce site.', en: 'Origin not allowed for this site.' },
  unauthenticated: { fr: 'Connexion requise.', en: 'Authentication required.' },
  invalid_credentials: { fr: 'Identifiants incorrects.', en: 'Invalid credentials.' },
  totp_required: { fr: 'Code de vérification requis.', en: 'Verification code required.' },
  totp_invalid: { fr: 'Code de vérification incorrect.', en: 'Invalid verification code.' },
  totp_setup_required: {
    fr: 'Activez la double authentification avant de continuer.',
    en: 'Enable two-factor authentication before continuing.',
  },
  csrf_failed: { fr: 'Jeton CSRF manquant ou invalide.', en: 'Missing or invalid CSRF token.' },
  forbidden: { fr: "Vous n'avez pas les droits pour cette action.", en: 'You are not allowed to do this.' },
  not_found: { fr: 'Ressource introuvable.', en: 'Resource not found.' },
  conflict: { fr: 'Conflit avec une donnée existante.', en: 'Conflicts with existing data.' },
  module_unavailable: { fr: "Ce module n'est pas encore disponible.", en: 'This module is not available yet.' },
  module_dependency: { fr: 'Dépendance de module non satisfaite.', en: 'Module dependency not satisfied.' },
  module_disabled: { fr: "Ce module n'est pas activé pour ce site.", en: 'This module is not enabled for this site.' },
  invalid_placement: { fr: 'Emplacement invalide.', en: 'Invalid placement.' },
  unsupported_media_type: { fr: 'Type de fichier non autorisé.', en: 'File type not allowed.' },
  payload_too_large: { fr: 'Fichier trop volumineux.', en: 'File too large.' },
  rate_limited: { fr: 'Trop de requêtes, réessayez plus tard.', en: 'Too many requests, try again later.' },
  internal: { fr: 'Erreur interne. Réessayez plus tard.', en: 'Internal error. Try again later.' },
} as const satisfies Record<string, { fr: string; en: string }>;

export type ErrorCode = keyof typeof messages;

const titles: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  413: 'Payload Too Large',
  503: 'Service Unavailable',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
};

export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly detailOverride: string | undefined;
  readonly errors: { path: string; message: string }[] | undefined;
  constructor(
    status: number,
    code: ErrorCode,
    opts: { detail?: string; errors?: { path: string; message: string }[] } = {},
  ) {
    super(code);
    this.status = status;
    this.code = code;
    this.detailOverride = opts.detail;
    this.errors = opts.errors;
  }
}

export const notFound = () => new AppError(404, 'not_found');
export const forbidden = () => new AppError(403, 'forbidden');

export function pickLocale(query: unknown, acceptLanguage: string | undefined): 'fr' | 'en' {
  const q = (query as { locale?: unknown } | undefined)?.locale;
  if (typeof q === 'string') return q.startsWith('en') ? 'en' : 'fr';
  if (acceptLanguage?.toLowerCase().startsWith('en')) return 'en';
  return 'fr';
}

export function toProblem(
  status: number,
  code: ErrorCode,
  locale: 'fr' | 'en',
  extra: { detail?: string; instance?: string; errors?: Problem['errors'] } = {},
): Problem {
  return {
    type: `urn:bonplan:problem:${code}`,
    title: titles[status] ?? 'Error',
    status,
    code,
    detail: extra.detail ?? messages[code][locale],
    ...(extra.instance ? { instance: extra.instance } : {}),
    ...(extra.errors ? { errors: extra.errors } : {}),
  };
}
