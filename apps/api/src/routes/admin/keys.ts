/**
 * API keys. Recognisable prefixes (`pk_`, `sk_`) make leaks detectable by secret scanners;
 * only the sha256 is stored, the full key is shown once.
 */
import { Admin } from '@kapi/bonplan-contracts';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { apiKeys } from '../../db/schema/core.ts';
import { audit } from '../../lib/audit.ts';
import { randomBase62, sha256 } from '../../lib/crypto.ts';
import { dateOrNull, iso, isoOrNull } from '../../lib/dates.ts';
import { AppError, notFound } from '../../lib/errors.ts';
import { currentUser } from '../../plugins/access.ts';
import type { ApiKeyRow } from '../../services/sites.ts';

export function generateApiKey(type: 'publishable' | 'secret') {
  const secret = `${type === 'publishable' ? 'pk' : 'sk'}_live_${randomBase62(32)}`;
  return { secret, prefix: secret.slice(0, 12), hash: sha256(secret) };
}

const toAdminKey = (k: ApiKeyRow) => ({
  id: k.id,
  siteId: k.siteId,
  name: k.name,
  type: k.type,
  prefix: k.prefix,
  scopes: k.scopes,
  lastUsedAt: isoOrNull(k.lastUsedAt),
  expiresAt: isoOrNull(k.expiresAt),
  revokedAt: isoOrNull(k.revokedAt),
  createdAt: iso(k.createdAt),
});

const keyRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.ctx;
  const tags = ['admin'];
  const superAdmin = { access: { kind: 'admin' as const, role: 'super_admin' as const } };

  app.get(
    '/sites/:siteId/keys',
    { config: superAdmin, schema: { tags, params: Admin.SiteIdParams, response: { 200: z.array(Admin.AdminApiKey) } } },
    async (req) =>
      (
        await db.select().from(apiKeys).where(eq(apiKeys.siteId, req.params.siteId)).orderBy(desc(apiKeys.createdAt))
      ).map(toAdminKey),
  );

  app.post(
    '/sites/:siteId/keys',
    {
      config: superAdmin,
      schema: {
        tags,
        summary: 'Créer une clé (affichée une seule fois)',
        params: Admin.SiteIdParams,
        body: Admin.ApiKeyCreateBody,
        response: { 200: Admin.ApiKeyCreated },
      },
    },
    async (req) => {
      const site = await app.ctx.sites.byId(req.params.siteId);
      if (!site) throw notFound();
      if (req.body.type === 'publishable' && req.body.scopes.length) {
        throw new AppError(400, 'validation_failed', {
          errors: [{ path: 'body.scopes', message: 'une clé publiable est en lecture seule, sans portée' }],
        });
      }
      const { secret, prefix, hash } = generateApiKey(req.body.type);
      const [row] = await db
        .insert(apiKeys)
        .values({
          siteId: site.id,
          name: req.body.name,
          type: req.body.type,
          scopes: req.body.scopes,
          expiresAt: dateOrNull(req.body.expiresAt),
          prefix,
          keyHash: hash,
          createdByUserId: currentUser(req).id,
        })
        .returning();
      await audit(db, req, {
        action: 'api_key.create',
        targetType: 'api_key',
        targetId: row!.id,
        siteId: site.id,
        details: { type: row!.type, prefix, scopes: row!.scopes },
      });
      return { key: toAdminKey(row!), secret };
    },
  );

  app.post(
    '/keys/:id/revoke',
    { config: superAdmin, schema: { tags, params: Admin.IdParams, response: { 200: Admin.AdminApiKey } } },
    async (req) => {
      const [row] = await db
        .update(apiKeys)
        .set({ revokedAt: new Date() })
        .where(and(eq(apiKeys.id, req.params.id), isNull(apiKeys.revokedAt)))
        .returning();
      if (!row) throw notFound();
      app.ctx.sites.invalidate();
      await audit(db, req, {
        action: 'api_key.revoke',
        targetType: 'api_key',
        targetId: row.id,
        siteId: row.siteId,
        details: { prefix: row.prefix },
      });
      return toAdminKey(row);
    },
  );
};
export default keyRoutes;
