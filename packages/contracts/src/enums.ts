import { z } from 'zod';

export const ContentStatus = z.enum(['draft', 'in_review', 'published', 'archived']);
export type ContentStatus = z.infer<typeof ContentStatus>;

export const ContentSource = z.enum(['admin', 'ingest']);
export const ContentType = z.enum(['promotion', 'article', 'tender']);
export type ContentType = z.infer<typeof ContentType>;

export const SectionType = z.enum(['promotions', 'articles', 'tenders', 'link']);
export type SectionType = z.infer<typeof SectionType>;

export const PromotionKind = z.enum(['poster', 'card']);
export const TenderPhase = z.enum(['open', 'evaluating', 'closed', 'awarded', 'cancelled']);

export const UserRole = z.enum(['super_admin', 'editor']);
export type UserRole = z.infer<typeof UserRole>;

export const ApiKeyType = z.enum(['publishable', 'secret']);
export type ApiKeyType = z.infer<typeof ApiKeyType>;

/** Scopes a secret key can carry. `promotions:write` is reserved for later. */
export const ApiKeyScope = z.enum(['articles:write', 'assets:write', 'promotions:write']);

export const ModuleStatus = z.enum(['available', 'planned']);
export const AssetBucket = z.enum(['public', 'private']);
export const ScanStatus = z.enum(['pending', 'clean', 'infected', 'skipped']);

export const WebhookEvent = z.enum(['content.published', 'content.updated', 'content.unpublished']);
export type WebhookEvent = z.infer<typeof WebhookEvent>;
