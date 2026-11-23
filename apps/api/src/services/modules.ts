import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { siteModules } from '../db/schema/core.ts';
import { AppError } from '../lib/errors.ts';
import type { ModuleManifest } from '../modules/types.ts';

export type ModuleState = { enabled: boolean; settings: Record<string, unknown>; enabledAt: Date | null };

export class ModuleService {
  readonly byKey: Map<string, ModuleManifest>;
  private readonly db: Db;
  readonly manifests: readonly ModuleManifest[];
  constructor(db: Db, manifests: readonly ModuleManifest[]) {
    this.db = db;
    this.manifests = manifests;
    this.byKey = new Map(manifests.map((m) => [m.key, m]));
  }

  get(key: string): ModuleManifest | undefined {
    return this.byKey.get(key);
  }

  jsonSchema(m: ModuleManifest): Record<string, unknown> {
    return z.toJSONSchema(m.settingsSchema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  }

  /** Stored settings merged over the schema defaults. Invalid stored data falls back to defaults. */
  parseSettings(m: ModuleManifest, raw: unknown): Record<string, unknown> {
    const r = m.settingsSchema.safeParse(raw ?? {});
    return (r.success ? r.data : m.settingsSchema.parse({})) as Record<string, unknown>;
  }

  async forSite(siteId: string): Promise<Map<string, ModuleState>> {
    const rows = await this.db.select().from(siteModules).where(eq(siteModules.siteId, siteId));
    const out = new Map<string, ModuleState>();
    for (const m of this.manifests) {
      const row = rows.find((r) => r.moduleKey === m.key);
      out.set(m.key, {
        // A planned module is never enabled, whatever the data says.
        enabled: m.status === 'available' && (row?.enabled ?? false),
        settings: this.parseSettings(m, row?.settings),
        enabledAt: row?.enabledAt ?? null,
      });
    }
    return out;
  }

  async isEnabled(siteId: string, key: string): Promise<boolean> {
    const m = this.byKey.get(key);
    if (m?.status !== 'available') return false;
    const [row] = await this.db
      .select({ enabled: siteModules.enabled })
      .from(siteModules)
      .where(and(eq(siteModules.siteId, siteId), eq(siteModules.moduleKey, key)))
      .limit(1);
    return row?.enabled ?? false;
  }

  async publicState(siteId: string) {
    const states = await this.forSite(siteId);
    const out: Record<string, { enabled: boolean; publicSettings: Record<string, unknown> }> = {};
    for (const m of this.manifests) {
      const s = states.get(m.key);
      out[m.key] = {
        enabled: s?.enabled ?? false,
        publicSettings: s?.enabled ? m.publicSettings(s.settings as never) : {},
      };
    }
    return out;
  }

  /** Which module provides a section type (`link` is core and needs none). */
  moduleForSectionType(type: string): ModuleManifest | undefined {
    return this.manifests.find((m) => m.sectionTypes.includes(type as never));
  }

  /**
   * Validates and applies a toggle/settings change. Rules: planned modules cannot be enabled;
   * enabling needs every dependency enabled; disabling is refused while a dependent is enabled.
   */
  async update(
    siteId: string,
    key: string,
    change: { enabled?: boolean | undefined; settings?: Record<string, unknown> | undefined },
    userId: string,
  ): Promise<ModuleState> {
    const m = this.byKey.get(key);
    if (!m) throw new AppError(404, 'not_found');
    const current = await this.forSite(siteId);
    const cur = current.get(key);
    if (!cur) throw new AppError(404, 'not_found');

    if (change.enabled === true && m.status !== 'available') throw new AppError(422, 'module_unavailable');
    if (change.enabled === true) {
      const missing = m.dependsOn.filter((d) => !current.get(d)?.enabled);
      if (missing.length) {
        throw new AppError(422, 'module_dependency', {
          detail: `Activez d'abord : ${missing.map((d) => this.byKey.get(d)?.name ?? d).join(', ')}.`,
        });
      }
    }
    if (change.enabled === false) {
      const dependents = this.manifests.filter((d) => d.dependsOn.includes(key) && current.get(d.key)?.enabled);
      if (dependents.length) {
        throw new AppError(422, 'module_dependency', {
          detail: `Désactivez d'abord : ${dependents.map((d) => d.name).join(', ')}.`,
        });
      }
    }

    let settings = cur.settings;
    if (change.settings) {
      // Merged into the current settings, so a form that edits a few keys keeps the others.
      const parsed = m.settingsSchema.safeParse({ ...cur.settings, ...change.settings });
      if (!parsed.success) {
        throw new AppError(400, 'validation_failed', {
          errors: parsed.error.issues.map((i) => ({ path: `settings.${i.path.join('.')}`, message: i.message })),
        });
      }
      settings = parsed.data as Record<string, unknown>;
    }
    const enabled = change.enabled ?? cur.enabled;
    const enabledAt = enabled && !cur.enabled ? new Date() : enabled ? cur.enabledAt : null;
    await this.db
      .insert(siteModules)
      .values({ siteId, moduleKey: key, enabled, settings, enabledByUserId: userId, enabledAt })
      .onConflictDoUpdate({
        target: [siteModules.siteId, siteModules.moduleKey],
        set: {
          enabled,
          settings,
          enabledAt,
          updatedAt: new Date(),
          ...(change.enabled !== undefined ? { enabledByUserId: userId } : {}),
        },
      });
    return { enabled, settings, enabledAt };
  }
}
