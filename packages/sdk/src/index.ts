/**
 * @kapi/bonplan-sdk: typed client for the Bon Plan public API.
 *
 *   const bonplan = createBonPlanClient({
 *     baseUrl: process.env.BONPLAN_API_URL!,
 *     site: 'diwa',
 *     key: process.env.NEXT_PUBLIC_BONPLAN_KEY!, // publishable key (pk_…)
 *     next: { revalidate: 300 },                 // optional, Next.js data cache
 *   });
 *   const { items } = await bonplan.listPromotions({ locale: 'fr' });
 *
 * The API returns data only. Each site composes its own page.
 */
import createClient from 'openapi-fetch';
import type { paths } from './schema.js';

export type { components, paths } from './schema.js';
export type BonPlanSite = Awaited<ReturnType<BonPlanClient['getSite']>>;
export type BonPlanSectionList = Awaited<ReturnType<BonPlanClient['getSections']>>;
export type BonPlanSection = BonPlanSectionList['items'][number];
export type BonPlanPromotionList = Awaited<ReturnType<BonPlanClient['listPromotions']>>;
export type BonPlanPromotion = BonPlanPromotionList['items'][number];
export type BonPlanArticleList = Awaited<ReturnType<BonPlanClient['listArticles']>>;
export type BonPlanArticleSummary = BonPlanArticleList['items'][number];
export type BonPlanArticle = Awaited<ReturnType<BonPlanClient['getArticle']>>;
/** The page layout set for the site in the admin (texts: null = keep the site's own text). */
export type BonPlanPage = BonPlanPromotionList['page'];

type ListQuery = { section?: string; locale?: string; cursor?: string; limit?: number };

type Connection = {
  baseUrl: string;
  site: string;
  /** Publishable key (`pk_…`). Never put a secret key (`sk_…`) in a browser. */
  key: string;
};

/**
 * Either the connection link generated in the admin (Sites → the site → Connexion du site), e.g.
 * `https://api.example/v1/sites/diwa?key=pk_…`, or its three parts.
 */
export type BonPlanClientOptions = (Connection | { link: string }) & {
  locale?: string;
  fetch?: (input: Request, init?: RequestInit) => Promise<Response>;
  /** Next.js data-cache options; tags are added per call so webhooks can revalidate them. */
  next?: { revalidate?: number | false };
  timeoutMs?: number;
};

export class BonPlanError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly problem: unknown;
  constructor(status: number, problem: unknown) {
    const p = (problem ?? {}) as { code?: string; detail?: string };
    super(p.detail ?? `Bon Plan API error ${status}`);
    this.name = 'BonPlanError';
    this.status = status;
    this.code = p.code;
    this.problem = problem;
  }
}

/** Cache tags used by the API's revalidation webhooks (`payload.tags`). */
export function bonPlanTags(site: string, type?: 'promotion' | 'article', id?: string): string[] {
  return [
    `bonplan:${site}`,
    ...(type ? [`bonplan:${site}:${type}s`] : []),
    ...(type && id ? [`bonplan:${site}:${type}:${id}`] : []),
  ];
}

/** Splits a connection link into the API address, the site and its publishable key. */
export function parseConnectionLink(link: string): Connection {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    throw new Error('Bon Plan: invalid connection link');
  }
  const m = u.pathname.match(/^(.*)\/v1\/sites\/([^/]+)\/?$/);
  const key = u.searchParams.get('key');
  if (!m || !key) throw new Error('Bon Plan: the connection link must look like https://…/v1/sites/<site>?key=pk_…');
  return { baseUrl: u.origin + m[1], site: decodeURIComponent(m[2]!), key };
}

export function createBonPlanClient(options: BonPlanClientOptions) {
  const opts = { ...options, ...('link' in options ? parseConnectionLink(options.link) : options) };
  const baseFetch = opts.fetch ?? ((input: Request, init?: RequestInit) => globalThis.fetch(input, init));
  const client = createClient<paths>({
    baseUrl: opts.baseUrl.replace(/\/+$/, ''),
    headers: { 'X-BonPlan-Key': opts.key },
  });
  const site = opts.site;

  const fetchWith = (tags: string[]) => (req: Request) => {
    const init: RequestInit & { next?: { tags: string[]; revalidate?: number | false } } = {
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
      ...(opts.next ? { next: { ...opts.next, tags } } : {}),
    };
    return baseFetch(req, init);
  };

  /** Drops undefined values so the query string stays clean. */
  const query = <T extends Record<string, unknown>>(q: T) =>
    Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== '')) as Partial<T>;

  function unwrap<T>(r: { data?: T; error?: unknown; response: Response }): T {
    if (r.data !== undefined && r.response.ok) return r.data;
    throw new BonPlanError(r.response.status, r.error);
  }

  const api = {
    raw: client,

    /** Locales and enabled modules (with public settings) for this site. */
    async getSite() {
      return unwrap(
        await client.GET('/v1/sites/{site}', { params: { path: { site } }, fetch: fetchWith(bonPlanTags(site)) }),
      );
    },

    async getSections(q: { locale?: string } = {}) {
      const locale = q.locale ?? opts.locale;
      return unwrap(
        await client.GET('/v1/sites/{site}/sections', {
          params: { path: { site }, query: locale ? { locale } : {} },
          fetch: fetchWith(bonPlanTags(site)),
        }),
      );
    },

    async listPromotions(q: ListQuery = {}) {
      return unwrap(
        await client.GET('/v1/sites/{site}/promotions', {
          params: { path: { site }, query: query({ ...q, locale: q.locale ?? opts.locale }) },
          fetch: fetchWith(bonPlanTags(site, 'promotion')),
        }),
      );
    },

    async listArticles(q: ListQuery = {}) {
      return unwrap(
        await client.GET('/v1/sites/{site}/articles', {
          params: { path: { site }, query: query({ ...q, locale: q.locale ?? opts.locale }) },
          fetch: fetchWith(bonPlanTags(site, 'article')),
        }),
      );
    },

    /** One article by slug (a slug from any of the site languages works); 404 → BonPlanError. */
    async getArticle(slug: string, q: { locale?: string } = {}) {
      return unwrap(
        await client.GET('/v1/sites/{site}/articles/{slug}', {
          params: { path: { site, slug }, query: query({ locale: q.locale ?? opts.locale }) },
          fetch: fetchWith(bonPlanTags(site, 'article')),
        }),
      );
    },

    /** Follows cursors until the end (or `max` items, default 1000). */
    async allPromotions(q: { section?: string; locale?: string; max?: number } = {}) {
      const out: BonPlanPromotion[] = [];
      let cursor: string | undefined;
      do {
        const page = await api.listPromotions({ ...q, ...(cursor ? { cursor } : {}), limit: 100 });
        out.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor && out.length < (q.max ?? 1000));
      return out;
    },
  };
  return api;
}
export type BonPlanClient = ReturnType<typeof createBonPlanClient>;

/**
 * Rollout safety (CLAUDE.md §7): a site's Bon Plan page must never break if the API is down.
 *   const promos = await withFallback(() => bonplan.listPromotions(), localPromotions);
 */
export async function withFallback<T>(
  load: () => Promise<T>,
  fallback: T | (() => T),
  onError?: (e: unknown) => void,
): Promise<T> {
  try {
    return await load();
  } catch (e) {
    onError?.(e);
    return typeof fallback === 'function' ? (fallback as () => T)() : fallback;
  }
}

/** A menu entry the site owns (e.g. its local `/carriere`); the API never hears about it. */
export type LocalSection = {
  slug: string;
  title: string;
  href: string;
  external?: boolean;
  /** Sorts it among the API's sections; without it, `options.position` decides. */
  position?: number;
};

export function mergeSections(
  apiSections: BonPlanSection[],
  localSections: LocalSection[],
  options: { position?: 'start' | 'end' } = {},
): (BonPlanSection | (LocalSection & { type: 'local' }))[] {
  const seen = new Set(apiSections.map((s) => s.slug));
  const locals = localSections.filter((s) => !seen.has(s.slug)).map((s) => ({ ...s, type: 'local' as const }));
  const positioned = locals.filter((s) => s.position !== undefined);
  const loose = locals.filter((s) => s.position === undefined);
  const sorted = [...apiSections, ...positioned].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  return options.position === 'start' ? [...loose, ...sorted] : [...sorted, ...loose];
}
