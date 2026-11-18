/** Schemas for the ingestion API (`/v1/ingest/…`): secret key, server to server only. */
import { z } from 'zod';
import { IsoDateTime, Locale, Slug, Uuid } from './common.ts';
import { ContentStatus, ScanStatus } from './enums.ts';

export const ExternalId = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/, 'externalId invalide');

export const ExternalIdParams = z.object({ externalId: ExternalId });

const Translation = z.object({
  locale: Locale,
  title: z.string().min(1).max(200),
  slug: Slug.optional(),
  excerpt: z.string().max(1000).nullable().default(null),
  bodyMd: z.string().max(100_000).nullable().default(null),
});

const ArticleFields = {
  author: z.string().max(120).nullable().default(null),
  /** An asset uploaded first with POST /v1/ingest/assets (remote URLs are never fetched). */
  coverAssetId: Uuid.nullable().default(null),
  /** Optional embargo; the article still goes through moderation unless the site auto-publishes. */
  publishAt: IsoDateTime.nullable().default(null),
  translations: z
    .array(Translation)
    .min(1)
    .max(10)
    .refine((t) => new Set(t.map((x) => x.locale)).size === t.length, { message: 'une seule traduction par langue' }),
};

/** `externalId` makes the call idempotent; without it, send an `Idempotency-Key` header. */
export const IngestArticleBody = z.object({ externalId: ExternalId.optional(), ...ArticleFields });
export const IngestArticleUpdateBody = z.object(ArticleFields);

export const IngestArticleStatus = z.object({
  id: Uuid,
  externalId: z.string(),
  status: ContentStatus,
  visible: z.boolean(),
  slugs: z.record(z.string(), z.string()),
  updatedAt: IsoDateTime,
});
export type IngestArticleStatus = z.infer<typeof IngestArticleStatus>;

export const IngestAsset = z.object({
  id: Uuid,
  mime: z.string(),
  size: z.number().int(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  scanStatus: ScanStatus,
});
