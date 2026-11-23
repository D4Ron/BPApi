/**
 * Schemas for the public read API (`/v1/sites/{site}/…`). Data only, never markup: the page layout
 * is a few options and texts set in the admin, which each site applies in its own design.
 */
import { z } from 'zod';
import { CursorPage, IsoDateTime, Locale } from './common.ts';
import { PromotionKind, SectionType } from './enums.ts';

export const SiteParams = z.object({ site: z.string().min(1).max(40) });

export const PublicModuleState = z.object({
  enabled: z.boolean(),
  publicSettings: z.record(z.string(), z.unknown()),
});

export const PublicSite = z.object({
  slug: z.string(),
  name: z.string(),
  defaultLocale: Locale,
  locales: z.array(Locale),
  routeBase: z.string(),
  modules: z.record(z.string(), PublicModuleState),
});
export type PublicSite = z.infer<typeof PublicSite>;

export const PublicSection = z.object({
  slug: z.string(),
  type: SectionType,
  title: z.string(),
  position: z.number().int(),
  /** Where the section lives: `routeBase/slug` for content sections, the target for `link` sections. */
  href: z.string(),
  external: z.boolean(),
});
export type PublicSection = z.infer<typeof PublicSection>;

export const PublicSectionList = z.object({ locale: Locale, items: z.array(PublicSection) });

export const ImageVariant = z.object({
  format: z.enum(['webp', 'avif']),
  width: z.number().int(),
  height: z.number().int(),
  url: z.string(),
});

export const PublicImage = z.object({
  url: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  /** Tiny base64 WebP data URI, for blur-up placeholders. */
  placeholder: z.string().nullable(),
  variants: z.array(ImageVariant),
});
export type PublicImage = z.infer<typeof PublicImage>;

export const PublicPromotion = z.object({
  id: z.string(),
  kind: PromotionKind,
  locale: Locale,
  title: z.string(),
  slug: z.string(),
  excerpt: z.string().nullable(),
  bodyMd: z.string().nullable(),
  bodyHtml: z.string().nullable(),
  ctaLabel: z.string().nullable(),
  ctaUrl: z.string().nullable(),
  badge: z.string().nullable(),
  icon: z.string().nullable(),
  featured: z.boolean(),
  image: PublicImage.nullable(),
  section: z.string(),
  pinned: z.boolean(),
  position: z.number().int(),
  publishAt: IsoDateTime,
  unpublishAt: IsoDateTime.nullable(),
  updatedAt: IsoDateTime,
});
export type PublicPromotion = z.infer<typeof PublicPromotion>;

export const PromotionListQuery = CursorPage.extend({
  section: z.string().max(120).optional(),
  locale: Locale.optional(),
});

/* ---------- "Bons Plans & ZenCard" page layout (set per site in the admin) ---------- */

/** Texts a site may override, per language. Empty = the site keeps its own (translated) text. */
export const PageTexts = z.object({
  heroEyebrow: z.string().max(60).optional(),
  heroTitle: z.string().max(120).optional(),
  heroText: z.string().max(300).optional(),
  buttonLabel: z.string().max(60).optional(),
  sectionEyebrow: z.string().max(60).optional(),
  sectionTitle: z.string().max(120).optional(),
});
export type PageTexts = z.infer<typeof PageTexts>;
export const PAGE_TEXT_KEYS = [
  'heroEyebrow',
  'heroTitle',
  'heroText',
  'buttonLabel',
  'sectionEyebrow',
  'sectionTitle',
] as const;

/** Stored in the promotions module settings of each site. */
export const PromotionsPageSettings = z.object({
  showCounter: z.boolean().default(true),
  showZencardButton: z.boolean().default(true),
  showCards: z.boolean().default(true),
  columns: z.union([z.literal(3), z.literal(4)]).default(4),
  texts: z.record(z.string(), PageTexts).default({}),
});
export type PromotionsPageSettings = z.infer<typeof PromotionsPageSettings>;

/** The layout as a site reads it: options, and the texts for the requested language (null = keep the site's). */
export const PromotionsPage = z.object({
  showCounter: z.boolean(),
  showZencardButton: z.boolean(),
  showCards: z.boolean(),
  columns: z.number().int(),
  texts: z.object(
    Object.fromEntries(PAGE_TEXT_KEYS.map((k) => [k, z.string().nullable()])) as {
      [K in (typeof PAGE_TEXT_KEYS)[number]]: z.ZodNullable<z.ZodString>;
    },
  ),
});
export type PromotionsPage = z.infer<typeof PromotionsPage>;

export const PublicPromotionList = z.object({
  locale: Locale,
  items: z.array(PublicPromotion),
  nextCursor: z.string().nullable(),
  /** How the site should lay out its "Bons Plans & ZenCard" page (texts in `locale`). */
  page: PromotionsPage,
});

export const LocaleQueryOnly = z.object({ locale: Locale.optional() });

const Placed = {
  section: z.string(),
  pinned: z.boolean(),
  position: z.number().int(),
  publishAt: IsoDateTime,
  updatedAt: IsoDateTime,
};

/* ---------- Articles ---------- */

export const PublicArticleSummary = z.object({
  id: z.string(),
  locale: Locale,
  title: z.string(),
  slug: z.string(),
  excerpt: z.string().nullable(),
  author: z.string().nullable(),
  cover: PublicImage.nullable(),
  ...Placed,
});
export type PublicArticleSummary = z.infer<typeof PublicArticleSummary>;

export const PublicArticle = PublicArticleSummary.extend({
  bodyMd: z.string().nullable(),
  bodyHtml: z.string().nullable(),
});
export type PublicArticle = z.infer<typeof PublicArticle>;

export const ArticleListQuery = CursorPage.extend({
  section: z.string().max(120).optional(),
  locale: Locale.optional(),
});
export const PublicArticleList = z.object({
  locale: Locale,
  items: z.array(PublicArticleSummary),
  nextCursor: z.string().nullable(),
});
export const ArticleParams = SiteParams.extend({ slug: z.string().min(1).max(200) });
