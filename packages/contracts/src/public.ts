/** Schemas for the public read API (`/v1/sites/{site}/…`). Data only, never markup or layout. */
import { z } from 'zod';
import { CursorPage, IsoDateTime, Locale } from './common.ts';
import { PromotionKind, SectionType, TenderPhase } from './enums.ts';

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

export const PublicPromotionList = z.object({
  locale: Locale,
  items: z.array(PublicPromotion),
  nextCursor: z.string().nullable(),
});

export const LocaleQueryOnly = z.object({ locale: Locale.optional() });

export const PublicDocument = z.object({
  url: z.string(),
  name: z.string().nullable(),
  mime: z.string(),
  size: z.number().int(),
});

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

/* ---------- Tenders ---------- */

export const PublicTenderSummary = z.object({
  id: z.string(),
  reference: z.string(),
  locale: Locale,
  title: z.string(),
  slug: z.string(),
  excerpt: z.string().nullable(),
  location: z.string().nullable(),
  /** Null means open-ended. */
  deadline: IsoDateTime.nullable(),
  /** `open` turns into `evaluating` by itself once the deadline has passed. */
  phase: TenderPhase,
  issuer: z.object({ slug: z.string(), name: z.string() }),
  ...Placed,
});
export type PublicTenderSummary = z.infer<typeof PublicTenderSummary>;

export const PublicTender = PublicTenderSummary.extend({
  bodyMd: z.string().nullable(),
  bodyHtml: z.string().nullable(),
  documents: z.array(PublicDocument),
  /** How to reply offline, shown while the `tender-responses` module is off. */
  submission: z.object({
    email: z.string().nullable(),
    url: z.string().nullable(),
    instructions: z.string().nullable(),
  }),
});
export type PublicTender = z.infer<typeof PublicTender>;

export const TenderListQuery = CursorPage.extend({
  phase: TenderPhase.optional(),
  section: z.string().max(120).optional(),
  locale: Locale.optional(),
});
export const PublicTenderList = z.object({
  locale: Locale,
  items: z.array(PublicTenderSummary),
  nextCursor: z.string().nullable(),
});
export const TenderParams = SiteParams.extend({ reference: z.string().min(1).max(120) });
