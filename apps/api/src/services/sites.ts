/**
 * Hot-path lookups for public routes (site by slug, key by hash) with a short in-memory TTL.
 * Admin writes call `invalidate()`; other replicas converge within TTL_MS.
 */
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { apiKeys, sites } from '../db/schema/core.ts';

export type SiteRow = typeof sites.$inferSelect;
export type ApiKeyRow = typeof apiKeys.$inferSelect;

const TTL_MS = 15_000;

export class SiteDirectory {
  #sites = new Map<string, { at: number; row: SiteRow | null }>();
  #keys = new Map<string, { at: number; row: ApiKeyRow | null }>();
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  async bySlug(slug: string): Promise<SiteRow | null> {
    const hit = this.#sites.get(slug);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.row;
    const [row] = await this.db.select().from(sites).where(eq(sites.slug, slug)).limit(1);
    this.#sites.set(slug, { at: Date.now(), row: row ?? null });
    return row ?? null;
  }

  async byId(id: string): Promise<SiteRow | null> {
    const [row] = await this.db.select().from(sites).where(eq(sites.id, id)).limit(1);
    return row ?? null;
  }

  async keyByHash(hash: string): Promise<ApiKeyRow | null> {
    const hit = this.#keys.get(hash);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.row;
    const [row] = await this.db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, hash)))
      .limit(1);
    this.#keys.set(hash, { at: Date.now(), row: row ?? null });
    if (this.#keys.size > 5000) this.#keys.clear();
    return row ?? null;
  }

  invalidate() {
    this.#sites.clear();
    this.#keys.clear();
  }
}
