import type { SectionType } from '@kapi/bonplan-contracts';
import type { FastifyPluginAsync } from 'fastify';
import type { z } from 'zod';

/**
 * A module is a feature switched on per site from the admin dashboard (CLAUDE.md §4.4).
 * Defined in code here; switched on in data (`site_modules`).
 */
export interface ModuleManifest<S extends z.ZodObject = z.ZodObject> {
  key: string;
  /** French, shown in the admin. */
  name: string;
  description: string;
  /** `planned` modules show in the dashboard but cannot be enabled. */
  status: 'available' | 'planned';
  dependsOn: readonly string[];
  sectionTypes: readonly SectionType[];
  /** Per-site settings. Every field needs a default so a freshly enabled module is valid. */
  settingsSchema: S;
  /** The subset of settings exposed by `GET /v1/sites/{site}`. */
  publicSettings: (settings: z.output<S>) => Record<string, unknown>;
  /** Registered under `/v1/sites/:site`; gated with `access: { kind: 'public', module: key }`. */
  publicRoutes?: FastifyPluginAsync;
  /** Registered under `/v1/admin`. */
  adminRoutes?: FastifyPluginAsync;
}

export const defineModule = <S extends z.ZodObject>(m: ModuleManifest<S>): ModuleManifest<S> => m;
