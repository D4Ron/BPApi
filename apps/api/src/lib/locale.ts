import type { SiteRow } from '../services/sites.ts';

/** Requested locale if the site serves it, else the site's default. */
export function resolveLocale(site: Pick<SiteRow, 'locales' | 'defaultLocale'>, requested: string | undefined) {
  return requested && site.locales.includes(requested) ? requested : site.defaultLocale;
}
