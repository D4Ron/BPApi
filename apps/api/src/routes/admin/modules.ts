/** Admin dashboard → "Modules": per-site toggles and settings. Super admin only, always audited. */
import { Admin } from '@kapi/bonplan-contracts';
import { asc } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { sites } from '../../db/schema/core.ts';
import { audit } from '../../lib/audit.ts';
import { isoOrNull } from '../../lib/dates.ts';
import { notFound } from '../../lib/errors.ts';
import { assertSiteAccess, currentUser } from '../../plugins/access.ts';

const moduleRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, modules } = app.ctx;
  const tags = ['admin'];

  app.get(
    '/modules',
    {
      config: { access: { kind: 'admin' } },
      schema: { tags, summary: 'Modules et leur état par site', response: { 200: z.array(Admin.AdminModule) } },
    },
    async (req) => {
      const user = currentUser(req);
      const allSites = await db.select({ id: sites.id }).from(sites).orderBy(asc(sites.slug));
      const visible = user.role === 'super_admin' ? allSites : allSites.filter((s) => user.siteIds.includes(s.id));
      const states = new Map(await Promise.all(visible.map(async (s) => [s.id, await modules.forSite(s.id)] as const)));
      return modules.manifests.map((m) => ({
        key: m.key,
        name: m.name,
        description: m.description,
        status: m.status,
        dependsOn: [...m.dependsOn],
        sectionTypes: [...m.sectionTypes],
        settingsJsonSchema: modules.jsonSchema(m),
        sites: visible.map((s) => {
          const st = states.get(s.id)?.get(m.key);
          return {
            siteId: s.id,
            enabled: st?.enabled ?? false,
            settings: st?.settings ?? {},
            enabledAt: isoOrNull(st?.enabledAt),
          };
        }),
      }));
    },
  );

  app.put(
    '/sites/:siteId/modules/:key',
    {
      config: { access: { kind: 'admin', role: 'super_admin' } },
      schema: {
        tags,
        summary: 'Activer/désactiver un module ou changer ses réglages',
        params: Admin.ModuleParams,
        body: Admin.ModuleUpdateBody,
        response: { 200: Admin.ModuleSiteState },
      },
    },
    async (req) => {
      const { siteId, key } = req.params;
      assertSiteAccess(req, siteId);
      if (!(await app.ctx.sites.byId(siteId))) throw notFound();
      const before = (await modules.forSite(siteId)).get(key);
      const st = await modules.update(siteId, key, req.body, currentUser(req).id);
      const toggled = req.body.enabled !== undefined && req.body.enabled !== before?.enabled;
      await audit(db, req, {
        action: toggled ? (st.enabled ? 'module.enable' : 'module.disable') : 'module.settings',
        targetType: 'module',
        targetId: key,
        siteId,
        details: { settings: st.settings },
      });
      return { siteId, enabled: st.enabled, settings: st.settings, enabledAt: isoOrNull(st.enabledAt) };
    },
  );
};
export default moduleRoutes;
