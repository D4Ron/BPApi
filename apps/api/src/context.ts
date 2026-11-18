import type { Config } from './config.ts';
import type { Db } from './db/client.ts';
import type { ClamAV } from './lib/clamav.ts';
import type { SecretBox } from './lib/crypto.ts';
import type { Jobs } from './lib/jobs.ts';
import type { Storage } from './lib/storage.ts';
import type { ModuleService } from './services/modules.ts';
import type { ApiKeyRow, SiteDirectory, SiteRow } from './services/sites.ts';
import type { ContentEvents } from './services/webhooks.ts';

export type AppContext = {
  config: Config;
  db: Db;
  storage: Storage;
  jobs: Jobs;
  box: SecretBox;
  sites: SiteDirectory;
  modules: ModuleService;
  events: ContentEvents;
  /** Antivirus for non-central uploads; null when not configured (dev/test only). */
  av: Pick<ClamAV, 'scan' | 'ping'> | null;
  /** Readiness probe for the rate-limit store, when there is one. */
  pingValkey: (() => Promise<unknown>) | null;
};

/**
 * Every route declares who may call it (CLAUDE.md §6: deny by default). A `/v1` route without
 * `config.access` makes the app refuse to boot.
 */
export type Access =
  | { kind: 'none' }
  | { kind: 'login' }
  | { kind: 'public'; module?: string }
  | { kind: 'admin'; role?: 'super_admin'; allowWithoutTotp?: boolean }
  /** Secret key (`Authorization: Bearer sk_…`), server to server, with a required scope. */
  | { kind: 'ingest'; scope: 'articles:write' | 'assets:write'; module?: string };

export type AdminUser = {
  id: string;
  email: string;
  name: string | null;
  role: 'super_admin' | 'editor';
  siteIds: string[];
  totpEnabled: boolean;
};

export type Actor =
  | { kind: 'user'; user: AdminUser; sessionId: string; csrfToken: string }
  | { kind: 'key'; key: ApiKeyRow };

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: Access;
  }
  interface FastifyRequest {
    actor: Actor | null;
    publicSite: SiteRow | null;
    ipHash: string | null;
  }
  interface FastifyInstance {
    ctx: AppContext;
  }
}
