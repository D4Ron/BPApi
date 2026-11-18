import { Admin } from '@kapi/bonplan-contracts';
import { and, asc, count, eq, gt, inArray, isNull, max, or } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { apiKeys, sites } from '../../db/schema/core.ts';
import { audit } from '../../lib/audit.ts';
import { randomToken } from '../../lib/crypto.ts';
import { iso, isoOrNull } from '../../lib/dates.ts';
import { notFound } from '../../lib/errors.ts';
import { assertSiteAccess, currentUser } from '../../plugins/access.ts';
import type { SiteRow } from '../../services/sites.ts';

type Connection = { activeKeys: number; lastApiCallAt: string | null };
const NO_CONNECTION: Connection = { activeKeys: 0, lastApiCallAt: null };

/** Active publishable keys per site and when one was last used by a public read. */
export async function connections(db: Db, siteIds: string[]): Promise<Map<string, Connection>> {
  if (!siteIds.length) return new Map();
  const rows = await db
    .select({ siteId: apiKeys.siteId, activeKeys: count(), lastUsedAt: max(apiKeys.lastUsedAt) })
    .from(apiKeys)
    .where(
      and(
        inArray(apiKeys.siteId, siteIds),
        eq(apiKeys.type, 'publishable'),
        isNull(apiKeys.revokedAt),
        or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, new Date())),
      ),
    )
    .groupBy(apiKeys.siteId);
  return new Map(rows.map((r) => [r.siteId, { activeKeys: r.activeKeys, lastApiCallAt: isoOrNull(r.lastUsedAt) }]));
}

export function toAdminSite(s: SiteRow, connection: Connection = NO_CONNECTION) {
  return {
    id: s.id,
    slug: s.slug,
    name: s.name,
    defaultLocale: s.defaultLocale,
    locales: s.locales,
    allowedOrigins: s.allowedOrigins,
    routeBase: s.routeBase,
    revalidateWebhookUrl: s.revalidateWebhookUrl,
    hasWebhookSecret: s.webhookSecretEnc !== null,
    notificationEmails: s.notificationEmails,
    autoPublishIngested: s.autoPublishIngested,
    captchaRequired: s.captchaRequired,
    connection,
    createdAt: iso(s.createdAt),
    updatedAt: iso(s.updatedAt),
  };
}

const siteRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.ctx;
  const tags = ['admin'];
  const superAdmin = { access: { kind: 'admin' as const, role: 'super_admin' as const } };
  const anyAdmin = { access: { kind: 'admin' as const } };

  app.get(
    '/sites',
    {
      config: anyAdmin,
      schema: { tags, summary: 'Sites (filtrés selon le périmètre)', response: { 200: z.array(Admin.AdminSite) } },
    },
    async (req) => {
      const user = currentUser(req);
      const rows =
        user.role === 'super_admin'
          ? await db.select().from(sites).orderBy(asc(sites.slug))
          : user.siteIds.length
            ? await db.select().from(sites).where(inArray(sites.id, user.siteIds)).orderBy(asc(sites.slug))
            : [];
      const conn = await connections(
        db,
        rows.map((r) => r.id),
      );
      return rows.map((r) => toAdminSite(r, conn.get(r.id)));
    },
  );

  app.get(
    '/sites/:id',
    { config: anyAdmin, schema: { tags, params: Admin.IdParams, response: { 200: Admin.AdminSite } } },
    async (req) => {
      assertSiteAccess(req, req.params.id);
      const site = await app.ctx.sites.byId(req.params.id);
      if (!site) throw notFound();
      return toAdminSite(site, (await connections(db, [site.id])).get(site.id));
    },
  );

  app.post(
    '/sites',
    { config: superAdmin, schema: { tags, body: Admin.SiteCreateBody, response: { 200: Admin.AdminSite } } },
    async (req) => {
      const [row] = await db.insert(sites).values(req.body).returning();
      app.ctx.sites.invalidate();
      await audit(db, req, {
        action: 'site.create',
        targetType: 'site',
        targetId: row!.id,
        siteId: row!.id,
        details: { slug: row!.slug },
      });
      return toAdminSite(row!, (await connections(db, [row!.id])).get(row!.id));
    },
  );

  app.patch(
    '/sites/:id',
    {
      config: superAdmin,
      schema: { tags, params: Admin.IdParams, body: Admin.SiteUpdateBody, response: { 200: Admin.AdminSite } },
    },
    async (req) => {
      const current = await app.ctx.sites.byId(req.params.id);
      if (!current) throw notFound();
      const next = { ...current, ...req.body };
      if (!next.locales.includes(next.defaultLocale)) {
        req.body.locales = [...new Set([...next.locales, next.defaultLocale])];
      }
      const [row] = await db
        .update(sites)
        .set({ ...req.body, updatedAt: new Date() })
        .where(eq(sites.id, req.params.id))
        .returning();
      app.ctx.sites.invalidate();
      await audit(db, req, {
        action: 'site.update',
        targetType: 'site',
        targetId: row!.id,
        siteId: row!.id,
        details: { fields: Object.keys(req.body) },
      });
      return toAdminSite(row!, (await connections(db, [row!.id])).get(row!.id));
    },
  );

  app.post(
    '/sites/:id/webhook-secret',
    {
      config: superAdmin,
      schema: {
        tags,
        summary: 'Générer un nouveau secret de webhook (affiché une seule fois)',
        params: Admin.IdParams,
        response: { 200: Admin.WebhookSecretReveal },
      },
    },
    async (req) => {
      const secret = `whsec_${randomToken(32)}`;
      const [row] = await db
        .update(sites)
        .set({ webhookSecretEnc: app.ctx.box.seal(secret), updatedAt: new Date() })
        .where(eq(sites.id, req.params.id))
        .returning({ id: sites.id });
      if (!row) throw notFound();
      await audit(db, req, {
        action: 'site.webhook_secret_rotated',
        targetType: 'site',
        targetId: row.id,
        siteId: row.id,
      });
      return { webhookSecret: secret };
    },
  );
};
export default siteRoutes;
