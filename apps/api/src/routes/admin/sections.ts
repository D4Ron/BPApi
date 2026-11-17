import { Admin } from '@kapi/bonplan-contracts';
import { asc, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { sections } from '../../db/schema/core.ts';
import { audit } from '../../lib/audit.ts';
import { AppError, notFound } from '../../lib/errors.ts';
import { assertSiteAccess } from '../../plugins/access.ts';

type SectionRow = typeof sections.$inferSelect;
const toAdminSection = (s: SectionRow) => ({
  id: s.id,
  siteId: s.siteId,
  slug: s.slug,
  type: s.type,
  titles: s.titles,
  position: s.position,
  visible: s.visible,
  linkUrl: s.linkUrl,
});

const sectionRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.ctx;
  const tags = ['admin'];
  const anyAdmin = { access: { kind: 'admin' as const } };

  app.get(
    '/sites/:siteId/sections',
    { config: anyAdmin, schema: { tags, params: Admin.SiteIdParams, response: { 200: z.array(Admin.AdminSection) } } },
    async (req) => {
      assertSiteAccess(req, req.params.siteId);
      const rows = await db
        .select()
        .from(sections)
        .where(eq(sections.siteId, req.params.siteId))
        .orderBy(asc(sections.position), asc(sections.slug));
      return rows.map(toAdminSection);
    },
  );

  app.post(
    '/sites/:siteId/sections',
    {
      config: anyAdmin,
      schema: {
        tags,
        summary: 'Créer une section (le module du type doit être activé)',
        params: Admin.SiteIdParams,
        body: Admin.SectionCreateBody,
        response: { 200: Admin.AdminSection },
      },
    },
    async (req) => {
      const { siteId } = req.params;
      assertSiteAccess(req, siteId);
      if (!(await app.ctx.sites.byId(siteId))) throw notFound();
      if (req.body.type !== 'link') {
        const m = app.ctx.modules.moduleForSectionType(req.body.type);
        if (!m || !(await app.ctx.modules.isEnabled(siteId, m.key))) throw new AppError(422, 'module_disabled');
      }
      const [row] = await db
        .insert(sections)
        .values({ ...req.body, siteId })
        .returning();
      await audit(db, req, {
        action: 'section.create',
        targetType: 'section',
        targetId: row!.id,
        siteId,
        details: { slug: row!.slug, type: row!.type },
      });
      return toAdminSection(row!);
    },
  );

  app.patch(
    '/sections/:id',
    {
      config: anyAdmin,
      schema: { tags, params: Admin.IdParams, body: Admin.SectionUpdateBody, response: { 200: Admin.AdminSection } },
    },
    async (req) => {
      const [cur] = await db.select().from(sections).where(eq(sections.id, req.params.id));
      if (!cur) throw notFound();
      assertSiteAccess(req, cur.siteId);
      if (req.body.linkUrl !== undefined && (cur.type === 'link') !== (req.body.linkUrl !== null)) {
        throw new AppError(400, 'validation_failed', {
          errors: [{ path: 'body.linkUrl', message: 'URL réservée aux sections « lien »' }],
        });
      }
      const [row] = await db
        .update(sections)
        .set({ ...req.body, updatedAt: new Date() })
        .where(eq(sections.id, cur.id))
        .returning();
      await audit(db, req, {
        action: 'section.update',
        targetType: 'section',
        targetId: cur.id,
        siteId: cur.siteId,
        details: { fields: Object.keys(req.body) },
      });
      return toAdminSection(row!);
    },
  );

  app.delete(
    '/sections/:id',
    {
      config: anyAdmin,
      schema: {
        tags,
        summary: 'Supprimer une section (et ses emplacements)',
        params: Admin.IdParams,
        response: { 200: Admin.Ok },
      },
    },
    async (req) => {
      const [cur] = await db.select().from(sections).where(eq(sections.id, req.params.id));
      if (!cur) throw notFound();
      assertSiteAccess(req, cur.siteId);
      await db.delete(sections).where(eq(sections.id, cur.id));
      await audit(db, req, {
        action: 'section.delete',
        targetType: 'section',
        targetId: cur.id,
        siteId: cur.siteId,
        details: { slug: cur.slug },
      });
      return { ok: true as const };
    },
  );
};
export default sectionRoutes;
