/**
 * Core tables: tenancy, access, sections, modules, assets, placements, audit, webhooks.
 * Content tables live with their module (src/modules/<key>/schema.ts).
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const id = () => uuid('id').primaryKey().default(sql`uuidv7()`);
export const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
export const createdAt = () => ts('created_at').notNull().defaultNow();
export const updatedAt = () => ts('updated_at').notNull().defaultNow();
const textArray = (name: string) => text(name).array().notNull().default(sql`'{}'::text[]`);

export const sites = pgTable(
  'sites',
  {
    id: id(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    defaultLocale: text('default_locale').notNull().default('fr'),
    locales: text('locales').array().notNull().default(sql`'{fr}'::text[]`),
    allowedOrigins: textArray('allowed_origins'),
    routeBase: text('route_base').notNull().default('/bon-plan'),
    revalidateWebhookUrl: text('revalidate_webhook_url'),
    /** AES-256-GCM ciphertext (see lib/crypto.ts), never the plain secret. */
    webhookSecretEnc: text('webhook_secret_enc'),
    notificationEmails: textArray('notification_emails'),
    autoPublishIngested: boolean('auto_publish_ingested').notNull().default(false),
    captchaRequired: boolean('captcha_required').notNull().default(false),
    /** Admin-only branding, shown on the site cards and in the preview. Colours are #rrggbb. */
    brandColor: text('brand_color'),
    brandAccent: text('brand_accent'),
    // biome-ignore lint/suspicious/noExplicitAny: assets is declared below; the FK is resolved lazily
    logoAssetId: uuid('logo_asset_id').references((): any => assets.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sites_slug_key').on(t.slug),
    check('sites_default_locale_in_locales', sql`${t.defaultLocale} = ANY(${t.locales})`),
    check('sites_brand_color_check', sql`${t.brandColor} IS NULL OR ${t.brandColor} ~ '^#[0-9a-f]{6}$'`),
    check('sites_brand_accent_check', sql`${t.brandAccent} IS NULL OR ${t.brandAccent} ~ '^#[0-9a-f]{6}$'`),
  ],
);

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull(),
    name: text('name'),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ['super_admin', 'editor'] }).notNull(),
    totpSecretEnc: text('totp_secret_enc'),
    totpEnabledAt: ts('totp_enabled_at'),
    disabledAt: ts('disabled_at'),
    lastLoginAt: ts('last_login_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('users_email_key').on(sql`lower(${t.email})`),
    check('users_role_check', sql`${t.role} IN ('super_admin', 'editor')`),
  ],
);

export const userSites = pgTable(
  'user_sites',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.siteId] })],
);

export const sessions = pgTable(
  'sessions',
  {
    /** sha256 of the cookie token; the token itself is never stored. */
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    csrfToken: text('csrf_token').notNull(),
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)],
);

export const apiKeys = pgTable(
  'api_keys',
  {
    id: id(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    type: text('type', { enum: ['publishable', 'secret'] }).notNull(),
    prefix: text('prefix').notNull(),
    keyHash: text('key_hash').notNull(),
    scopes: textArray('scopes'),
    lastUsedAt: ts('last_used_at'),
    expiresAt: ts('expires_at'),
    revokedAt: ts('revoked_at'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('api_keys_hash_key').on(t.keyHash),
    index('api_keys_site_idx').on(t.siteId),
    check('api_keys_type_check', sql`${t.type} IN ('publishable', 'secret')`),
  ],
);

export const siteModules = pgTable(
  'site_modules',
  {
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    moduleKey: text('module_key').notNull(),
    enabled: boolean('enabled').notNull().default(false),
    settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    enabledByUserId: uuid('enabled_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    enabledAt: ts('enabled_at'),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.moduleKey] })],
);

export const sections = pgTable(
  'sections',
  {
    id: id(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    type: text('type', { enum: ['promotions', 'articles', 'link'] }).notNull(),
    titles: jsonb('titles').$type<Record<string, string>>().notNull(),
    position: integer('position').notNull().default(0),
    visible: boolean('visible').notNull().default(true),
    linkUrl: text('link_url'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('sections_site_slug_key').on(t.siteId, t.slug),
    index('sections_site_position_idx').on(t.siteId, t.position),
    check('sections_type_check', sql`${t.type} IN ('promotions', 'articles', 'link')`),
    check('sections_link_check', sql`(${t.type} = 'link') = (${t.linkUrl} IS NOT NULL)`),
  ],
);

export type ImageVariantRow = {
  format: 'webp' | 'avif';
  width: number;
  height: number;
  key: string;
};

export const assets = pgTable(
  'assets',
  {
    id: id(),
    bucket: text('bucket', { enum: ['public', 'private'] }).notNull(),
    /** Generated by the server, never derived from user input. */
    key: text('key').notNull(),
    originalName: text('original_name'),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
    width: integer('width'),
    height: integer('height'),
    variants: jsonb('variants').$type<ImageVariantRow[]>().notNull().default(sql`'[]'::jsonb`),
    placeholder: text('placeholder'),
    scanStatus: text('scan_status', { enum: ['pending', 'clean', 'infected', 'skipped'] })
      .notNull()
      .default('pending'),
    uploadedByUserId: uuid('uploaded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    uploadedByKeyId: uuid('uploaded_by_key_id').references(() => apiKeys.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
    deletedAt: ts('deleted_at'),
  },
  (t) => [
    uniqueIndex('assets_bucket_key_key').on(t.bucket, t.key),
    check('assets_bucket_check', sql`${t.bucket} IN ('public', 'private')`),
    check('assets_scan_status_check', sql`${t.scanStatus} IN ('pending', 'clean', 'infected', 'skipped')`),
  ],
);

/** Publishes one content item to one or more sites (many-to-many, polymorphic on content). */
export const contentPlacements = pgTable(
  'content_placements',
  {
    id: id(),
    contentType: text('content_type', { enum: ['promotion', 'article'] }).notNull(),
    contentId: uuid('content_id').notNull(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    pinned: boolean('pinned').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    unique('content_placements_unique').on(t.contentType, t.contentId, t.sectionId),
    index('content_placements_site_idx').on(t.siteId, t.contentType, t.sectionId),
    index('content_placements_content_idx').on(t.contentType, t.contentId),
    check('content_placements_type_check', sql`${t.contentType} IN ('promotion', 'article')`),
  ],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: id(),
    at: ts('at').notNull().defaultNow(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorKeyId: uuid('actor_key_id').references(() => apiKeys.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    siteId: uuid('site_id').references(() => sites.id, { onDelete: 'set null' }),
    ipHash: text('ip_hash'),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  },
  (t) => [index('audit_log_at_idx').on(t.at), index('audit_log_action_idx').on(t.action, t.at)],
);

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: id(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    event: text('event').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: text('status', { enum: ['pending', 'delivered', 'failed'] })
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: ts('next_attempt_at'),
    lastStatusCode: integer('last_status_code'),
    lastError: text('last_error'),
    deliveredAt: ts('delivered_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('webhook_deliveries_status_idx').on(t.status, t.createdAt),
    check('webhook_deliveries_status_check', sql`${t.status} IN ('pending', 'delivered', 'failed')`),
  ],
);

/** Old id → new id, for redirects after the per-site imports. */
export const legacyIds = pgTable(
  'legacy_ids',
  {
    source: text('source').notNull(),
    oldId: text('old_id').notNull(),
    contentType: text('content_type').notNull(),
    newId: uuid('new_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.source, t.contentType, t.oldId] })],
);
