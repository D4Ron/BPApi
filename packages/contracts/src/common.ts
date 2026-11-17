import { z } from 'zod';

/** BCP 47-ish locale: `fr`, `en`, `pt`, `pt-BR`. */
export const Locale = z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'locale invalide');
export type Locale = z.infer<typeof Locale>;

export const Slug = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'slug invalide (minuscules, chiffres, tirets)');

export const Uuid = z.uuid();
export const IsoDateTime = z.iso.datetime({ offset: true });

/**
 * A link a site will render. Absolute http(s) URLs or site-relative paths only:
 * `javascript:`, `data:` and protocol-relative URLs are refused.
 */
export const SafeUrl = z
  .string()
  .max(2048)
  .refine(
    (v) => {
      if (v.startsWith('/')) return !v.startsWith('//');
      try {
        const u = new URL(v);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'URL invalide (http(s) ou chemin commençant par /)' },
  );

export const HttpUrl = z
  .string()
  .max(2048)
  .refine(
    (v) => {
      try {
        const u = new URL(v);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'URL http(s) attendue' },
  );

/** Origins for CORS: scheme + host + optional port, no path. */
export const Origin = z
  .string()
  .regex(/^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i, 'origine invalide (ex. https://exemple.tg)');

/** RFC 9457 problem details. */
export const Problem = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  code: z.string(),
  instance: z.string().optional(),
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});
export type Problem = z.infer<typeof Problem>;

export const CursorPage = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(24),
});

export const Translations = <T extends z.ZodRawShape>(shape: T) =>
  z.array(z.object({ locale: Locale, ...shape })).min(1);

export const LocaleQuery = z.object({ locale: Locale.optional() });
