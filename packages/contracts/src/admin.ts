/** Schemas for the admin API (`/v1/admin/…`), shared by apps/api and apps/admin. */
import { z } from 'zod';
import { HttpUrl, IsoDateTime, Locale, Origin, SafeUrl, Slug, Uuid } from './common.ts';
import {
  ApiKeyScope,
  ApiKeyType,
  AssetBucket,
  ContentSource,
  ContentStatus,
  ModuleStatus,
  PromotionKind,
  ScanStatus,
  SectionType,
  TenderPhase,
  UserRole,
} from './enums.ts';
import { ImageVariant } from './public.ts';

export const IdParams = z.object({ id: Uuid });
export const Ok = z.object({ ok: z.literal(true) });

/* ---------- Auth ---------- */

export const LoginBody = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
  totp: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});

export const Me = z.object({
  id: Uuid,
  email: z.string(),
  name: z.string().nullable(),
  role: UserRole,
  siteIds: z.array(Uuid),
  totpEnabled: z.boolean(),
  /** A super admin without TOTP can only reach the TOTP enrolment routes. */
  totpSetupRequired: z.boolean(),
  csrfToken: z.string(),
});
export type Me = z.infer<typeof Me>;

export const TotpSetup = z.object({ secret: z.string(), otpauthUrl: z.string() });
export const TotpEnableBody = z.object({ code: z.string().regex(/^\d{6}$/) });
export const ChangePasswordBody = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(12).max(200),
});

/* ---------- Sites ---------- */

export const AdminSite = z.object({
  id: Uuid,
  slug: z.string(),
  name: z.string(),
  defaultLocale: Locale,
  locales: z.array(Locale),
  allowedOrigins: z.array(z.string()),
  routeBase: z.string(),
  revalidateWebhookUrl: z.string().nullable(),
  hasWebhookSecret: z.boolean(),
  notificationEmails: z.array(z.string()),
  autoPublishIngested: z.boolean(),
  captchaRequired: z.boolean(),
  /** Whether the site reads the API: its active publishable keys and their most recent use. */
  connection: z.object({ activeKeys: z.number().int(), lastApiCallAt: IsoDateTime.nullable() }),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type AdminSite = z.infer<typeof AdminSite>;

const RouteBase = z
  .string()
  .regex(/^\/[a-z0-9-/]*$/, 'chemin invalide (ex. /bon-plan)')
  .max(120);

export const SiteCreateBody = z
  .object({
    slug: Slug.max(40),
    name: z.string().min(1).max(120),
    defaultLocale: Locale.default('fr'),
    locales: z.array(Locale).min(1).max(10).default(['fr']),
    allowedOrigins: z.array(Origin).max(20).default([]),
    routeBase: RouteBase.default('/bon-plan'),
    revalidateWebhookUrl: HttpUrl.nullable().default(null),
    notificationEmails: z.array(z.email()).max(20).default([]),
    autoPublishIngested: z.boolean().default(false),
    captchaRequired: z.boolean().default(false),
  })
  .refine((s) => s.locales.includes(s.defaultLocale), {
    message: 'la langue par défaut doit faire partie des langues',
    path: ['defaultLocale'],
  });

export const SiteUpdateBody = z.object({
  name: z.string().min(1).max(120).optional(),
  defaultLocale: Locale.optional(),
  locales: z.array(Locale).min(1).max(10).optional(),
  allowedOrigins: z.array(Origin).max(20).optional(),
  routeBase: RouteBase.optional(),
  revalidateWebhookUrl: HttpUrl.nullable().optional(),
  notificationEmails: z.array(z.email()).max(20).optional(),
  autoPublishIngested: z.boolean().optional(),
  captchaRequired: z.boolean().optional(),
});

/** Shown once, when rotated. */
export const WebhookSecretReveal = z.object({ webhookSecret: z.string() });

/* ---------- Users ---------- */

export const AdminUser = z.object({
  id: Uuid,
  email: z.string(),
  name: z.string().nullable(),
  role: UserRole,
  siteIds: z.array(Uuid),
  totpEnabled: z.boolean(),
  disabled: z.boolean(),
  lastLoginAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
});
export type AdminUser = z.infer<typeof AdminUser>;

export const UserCreateBody = z.object({
  email: z.email().max(254),
  name: z.string().max(120).nullable().default(null),
  password: z.string().min(12).max(200),
  role: UserRole,
  siteIds: z.array(Uuid).max(50).default([]),
});

export const UserUpdateBody = z.object({
  name: z.string().max(120).nullable().optional(),
  role: UserRole.optional(),
  siteIds: z.array(Uuid).max(50).optional(),
  disabled: z.boolean().optional(),
  password: z.string().min(12).max(200).optional(),
});

/* ---------- API keys ---------- */

export const AdminApiKey = z.object({
  id: Uuid,
  siteId: Uuid,
  name: z.string(),
  type: ApiKeyType,
  prefix: z.string(),
  scopes: z.array(z.string()),
  lastUsedAt: IsoDateTime.nullable(),
  expiresAt: IsoDateTime.nullable(),
  revokedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
});
export type AdminApiKey = z.infer<typeof AdminApiKey>;

export const ApiKeyCreateBody = z.object({
  name: z.string().min(1).max(120),
  type: ApiKeyType,
  scopes: z.array(ApiKeyScope).max(10).default([]),
  expiresAt: IsoDateTime.nullable().default(null),
});

/** The full key is returned once, at creation. Only its sha256 is stored. */
export const ApiKeyCreated = z.object({ key: AdminApiKey, secret: z.string() });

/* ---------- Sections ---------- */

export const AdminSection = z.object({
  id: Uuid,
  siteId: Uuid,
  slug: z.string(),
  type: SectionType,
  titles: z.record(z.string(), z.string()),
  position: z.number().int(),
  visible: z.boolean(),
  linkUrl: z.string().nullable(),
});
export type AdminSection = z.infer<typeof AdminSection>;

const Titles = z
  .record(Locale, z.string().min(1).max(160))
  .refine((t) => Object.keys(t).length > 0, { message: 'au moins un titre' });

export const SectionCreateBody = z
  .object({
    slug: Slug,
    type: SectionType,
    titles: Titles,
    position: z.number().int().min(0).max(10_000).default(0),
    visible: z.boolean().default(true),
    linkUrl: SafeUrl.nullable().default(null),
  })
  .refine((s) => (s.type === 'link') === (s.linkUrl !== null), {
    message: 'une section « lien » exige une URL, les autres non',
    path: ['linkUrl'],
  });

export const SectionUpdateBody = z.object({
  slug: Slug.optional(),
  titles: Titles.optional(),
  position: z.number().int().min(0).max(10_000).optional(),
  visible: z.boolean().optional(),
  linkUrl: SafeUrl.nullable().optional(),
});

export const SiteIdParams = z.object({ siteId: Uuid });

/* ---------- Modules ---------- */

export const ModuleSiteState = z.object({
  siteId: Uuid,
  enabled: z.boolean(),
  settings: z.record(z.string(), z.unknown()),
  enabledAt: IsoDateTime.nullable(),
});

export const AdminModule = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string(),
  status: ModuleStatus,
  dependsOn: z.array(z.string()),
  sectionTypes: z.array(SectionType),
  /** JSON Schema of the per-site settings, used to generate the settings form. */
  settingsJsonSchema: z.record(z.string(), z.unknown()),
  sites: z.array(ModuleSiteState),
});
export type AdminModule = z.infer<typeof AdminModule>;

export const ModuleParams = z.object({ siteId: Uuid, key: z.string().max(60) });
export const ModuleUpdateBody = z.object({
  enabled: z.boolean().optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});

/* ---------- Assets ---------- */

export const AdminAsset = z.object({
  id: Uuid,
  bucket: AssetBucket,
  mime: z.string(),
  size: z.number().int(),
  originalName: z.string().nullable(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  placeholder: z.string().nullable(),
  variants: z.array(ImageVariant),
  url: z.string().nullable(),
  scanStatus: ScanStatus,
  createdAt: IsoDateTime,
});
export type AdminAsset = z.infer<typeof AdminAsset>;

/* ---------- Placements ---------- */

export const Placement = z.object({
  siteId: Uuid,
  sectionId: Uuid,
  position: z.number().int().min(0).max(10_000).default(0),
  pinned: z.boolean().default(false),
});
export type Placement = z.infer<typeof Placement>;

/* ---------- Promotions ---------- */

export const PromotionTranslation = z.object({
  locale: Locale,
  title: z.string().min(1).max(200),
  slug: Slug.optional(),
  excerpt: z.string().max(1000).nullable().default(null),
  bodyMd: z.string().max(50_000).nullable().default(null),
  ctaLabel: z.string().max(80).nullable().default(null),
  badge: z.string().max(60).nullable().default(null),
});

export const PromotionBody = z
  .object({
    status: ContentStatus.default('draft'),
    publishAt: IsoDateTime.nullable().default(null),
    unpublishAt: IsoDateTime.nullable().default(null),
    kind: PromotionKind,
    icon: z
      .string()
      .regex(/^[a-z0-9-]{1,40}$/)
      .nullable()
      .default(null),
    featured: z.boolean().default(false),
    ctaUrl: SafeUrl.nullable().default(null),
    imageAssetId: Uuid.nullable().default(null),
    translations: z.array(PromotionTranslation).min(1).max(10),
    placements: z.array(Placement).max(50).default([]),
  })
  .refine((p) => !p.publishAt || !p.unpublishAt || p.unpublishAt > p.publishAt, {
    message: 'la date de fin doit suivre la date de publication',
    path: ['unpublishAt'],
  })
  .refine((p) => new Set(p.translations.map((t) => t.locale)).size === p.translations.length, {
    message: 'une seule traduction par langue',
    path: ['translations'],
  });
export type PromotionBody = z.infer<typeof PromotionBody>;

export const AdminPromotion = z.object({
  id: Uuid,
  status: ContentStatus,
  publishAt: IsoDateTime.nullable(),
  unpublishAt: IsoDateTime.nullable(),
  source: ContentSource,
  kind: PromotionKind,
  icon: z.string().nullable(),
  featured: z.boolean(),
  ctaUrl: z.string().nullable(),
  imageAssetId: Uuid.nullable(),
  image: AdminAsset.nullable(),
  translations: z.array(PromotionTranslation.extend({ slug: z.string(), bodyHtml: z.string().nullable() })),
  placements: z.array(Placement),
  visible: z.boolean(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type AdminPromotion = z.infer<typeof AdminPromotion>;

export const PromotionListQuery = z.object({
  siteId: Uuid.optional(),
  status: ContentStatus.optional(),
  q: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const AdminPromotionList = z.object({
  items: z.array(AdminPromotion),
  total: z.number().int(),
});

/* ---------- Audit ---------- */

export const AuditEntry = z.object({
  id: Uuid,
  at: IsoDateTime,
  actorUserId: Uuid.nullable(),
  actorEmail: z.string().nullable(),
  actorKeyId: Uuid.nullable(),
  action: z.string(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  siteId: Uuid.nullable(),
  details: z.record(z.string(), z.unknown()),
});

export const AuditQuery = z.object({
  before: IsoDateTime.optional(),
  action: z.string().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const AuditList = z.object({ items: z.array(AuditEntry), nextBefore: z.string().nullable() });

/* ---------- Shared content rules ---------- */

const windowOk = (p: { publishAt: string | null; unpublishAt: string | null }) =>
  !p.publishAt || !p.unpublishAt || p.unpublishAt > p.publishAt;
const oneLocaleEach = (p: { translations: { locale: string }[] }) =>
  new Set(p.translations.map((t) => t.locale)).size === p.translations.length;

const ContentCore = {
  status: ContentStatus.default('draft'),
  publishAt: IsoDateTime.nullable().default(null),
  unpublishAt: IsoDateTime.nullable().default(null),
  placements: z.array(Placement).max(50).default([]),
};

const AdminContentCore = {
  id: Uuid,
  status: ContentStatus,
  publishAt: IsoDateTime.nullable(),
  unpublishAt: IsoDateTime.nullable(),
  source: ContentSource,
  sourceSiteId: Uuid.nullable(),
  externalId: z.string().nullable(),
  placements: z.array(Placement),
  visible: z.boolean(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
};

export const ContentListQuery = z.object({
  siteId: Uuid.optional(),
  status: ContentStatus.optional(),
  source: ContentSource.optional(),
  q: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Moderation queue: approve publishes now (or at its date), reject archives. */
export const ModerateBody = z.object({ decision: z.enum(['approve', 'reject']) });

/* ---------- Articles ---------- */

export const ArticleTranslation = z.object({
  locale: Locale,
  title: z.string().min(1).max(200),
  slug: Slug.optional(),
  excerpt: z.string().max(1000).nullable().default(null),
  bodyMd: z.string().max(100_000).nullable().default(null),
});

export const ArticleBody = z
  .object({
    ...ContentCore,
    author: z.string().max(120).nullable().default(null),
    coverAssetId: Uuid.nullable().default(null),
    translations: z.array(ArticleTranslation).min(1).max(10),
  })
  .refine(windowOk, { message: 'la date de fin doit suivre la date de publication', path: ['unpublishAt'] })
  .refine(oneLocaleEach, { message: 'une seule traduction par langue', path: ['translations'] });
export type ArticleBody = z.infer<typeof ArticleBody>;

export const AdminArticle = z.object({
  ...AdminContentCore,
  author: z.string().nullable(),
  coverAssetId: Uuid.nullable(),
  cover: AdminAsset.nullable(),
  translations: z.array(ArticleTranslation.extend({ slug: z.string(), bodyHtml: z.string().nullable() })),
});
export type AdminArticle = z.infer<typeof AdminArticle>;
export const AdminArticleList = z.object({ items: z.array(AdminArticle), total: z.number().int() });

/* ---------- Tenders ---------- */

export const TenderTranslation = z.object({
  locale: Locale,
  title: z.string().min(1).max(250),
  slug: Slug.optional(),
  excerpt: z.string().max(1000).nullable().default(null),
  bodyMd: z.string().max(100_000).nullable().default(null),
  submissionInstructions: z.string().max(5000).nullable().default(null),
});

export const TenderBody = z
  .object({
    ...ContentCore,
    ownerSiteId: Uuid,
    reference: z
      .string()
      .min(1)
      .max(120)
      .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, 'référence invalide (lettres, chiffres, . _ / -)'),
    location: z.string().max(200).nullable().default(null),
    deadline: IsoDateTime.nullable().default(null),
    phase: TenderPhase.default('open'),
    documentAssetIds: z.array(Uuid).max(20).default([]),
    submissionEmail: z.email().nullable().default(null),
    submissionUrl: HttpUrl.nullable().default(null),
    translations: z.array(TenderTranslation).min(1).max(10),
  })
  .refine(windowOk, { message: 'la date de fin doit suivre la date de publication', path: ['unpublishAt'] })
  .refine(oneLocaleEach, { message: 'une seule traduction par langue', path: ['translations'] });
export type TenderBody = z.infer<typeof TenderBody>;

export const AdminTender = z.object({
  ...AdminContentCore,
  ownerSiteId: Uuid,
  reference: z.string(),
  location: z.string().nullable(),
  deadline: IsoDateTime.nullable(),
  phase: TenderPhase,
  /** `phase`, with `open` read as `evaluating` once the deadline has passed. */
  effectivePhase: TenderPhase,
  documentAssetIds: z.array(Uuid),
  documents: z.array(AdminAsset),
  submissionEmail: z.string().nullable(),
  submissionUrl: z.string().nullable(),
  translations: z.array(TenderTranslation.extend({ slug: z.string(), bodyHtml: z.string().nullable() })),
});
export type AdminTender = z.infer<typeof AdminTender>;
export const AdminTenderList = z.object({ items: z.array(AdminTender), total: z.number().int() });
export const TenderAdminListQuery = ContentListQuery.extend({ phase: TenderPhase.optional() });
