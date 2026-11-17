import { Admin } from '@kapi/bonplan-contracts';
import argon2 from 'argon2';
import { asc, eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Tx } from '../../db/client.ts';
import { sessions, sites, userSites, users } from '../../db/schema/core.ts';
import { audit } from '../../lib/audit.ts';
import { iso, isoOrNull } from '../../lib/dates.ts';
import { AppError, notFound } from '../../lib/errors.ts';
import { currentUser } from '../../plugins/access.ts';
import { ARGON2_OPTS } from './auth.ts';

const userRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.ctx;
  const tags = ['admin'];
  const superAdmin = { access: { kind: 'admin' as const, role: 'super_admin' as const } };

  async function toAdminUsers(rows: (typeof users.$inferSelect)[]) {
    const ids = rows.map((r) => r.id);
    const scope = ids.length ? await db.select().from(userSites).where(inArray(userSites.userId, ids)) : [];
    return rows.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      siteIds: scope.filter((s) => s.userId === u.id).map((s) => s.siteId),
      totpEnabled: u.totpEnabledAt !== null,
      disabled: u.disabledAt !== null,
      lastLoginAt: isoOrNull(u.lastLoginAt),
      createdAt: iso(u.createdAt),
    }));
  }

  async function setScope(tx: Tx, userId: string, siteIds: string[]) {
    const unique = [...new Set(siteIds)];
    if (unique.length) {
      const found = await tx.select({ id: sites.id }).from(sites).where(inArray(sites.id, unique));
      if (found.length !== unique.length) {
        throw new AppError(400, 'validation_failed', { errors: [{ path: 'body.siteIds', message: 'site inconnu' }] });
      }
    }
    await tx.delete(userSites).where(eq(userSites.userId, userId));
    if (unique.length) await tx.insert(userSites).values(unique.map((siteId) => ({ userId, siteId })));
  }

  app.get('/users', { config: superAdmin, schema: { tags, response: { 200: z.array(Admin.AdminUser) } } }, async () =>
    toAdminUsers(await db.select().from(users).orderBy(asc(users.email))),
  );

  app.post(
    '/users',
    { config: superAdmin, schema: { tags, body: Admin.UserCreateBody, response: { 200: Admin.AdminUser } } },
    async (req) => {
      const { siteIds, password, ...rest } = req.body;
      const row = await db.transaction(async (tx) => {
        const [u] = await tx
          .insert(users)
          .values({ ...rest, email: rest.email.toLowerCase(), passwordHash: await argon2.hash(password, ARGON2_OPTS) })
          .returning();
        await setScope(tx, u!.id, rest.role === 'editor' ? siteIds : []);
        return u!;
      });
      await audit(db, req, {
        action: 'user.create',
        targetType: 'user',
        targetId: row.id,
        details: { role: row.role, siteIds },
      });
      return (await toAdminUsers([row]))[0]!;
    },
  );

  app.patch(
    '/users/:id',
    {
      config: superAdmin,
      schema: { tags, params: Admin.IdParams, body: Admin.UserUpdateBody, response: { 200: Admin.AdminUser } },
    },
    async (req) => {
      const me = currentUser(req);
      const { siteIds, password, disabled, ...rest } = req.body;
      if (req.params.id === me.id && (disabled === true || rest.role === 'editor')) {
        throw new AppError(403, 'forbidden', {
          detail: 'Vous ne pouvez pas vous désactiver ou vous rétrograder vous-même.',
        });
      }
      const row = await db.transaction(async (tx) => {
        const [u] = await tx
          .update(users)
          .set({
            ...rest,
            ...(password ? { passwordHash: await argon2.hash(password, ARGON2_OPTS) } : {}),
            ...(disabled !== undefined ? { disabledAt: disabled ? new Date() : null } : {}),
            updatedAt: new Date(),
          })
          .where(eq(users.id, req.params.id))
          .returning();
        if (!u) throw notFound();
        if (siteIds !== undefined || rest.role === 'super_admin') {
          await setScope(tx, u.id, u.role === 'editor' ? (siteIds ?? []) : []);
        }
        // Disabling, demoting or resetting a password ends the user's sessions.
        if (disabled || password || rest.role) await tx.delete(sessions).where(eq(sessions.userId, u.id));
        return u;
      });
      await audit(db, req, {
        action: 'user.update',
        targetType: 'user',
        targetId: row.id,
        details: { fields: Object.keys(req.body).filter((k) => k !== 'password'), passwordReset: !!password },
      });
      return (await toAdminUsers([row]))[0]!;
    },
  );

  app.post(
    '/users/:id/reset-totp',
    {
      config: superAdmin,
      schema: {
        tags,
        summary: 'Réinitialiser la double authentification',
        params: Admin.IdParams,
        response: { 200: Admin.Ok },
      },
    },
    async (req) => {
      const [u] = await db
        .update(users)
        .set({ totpSecretEnc: null, totpEnabledAt: null, updatedAt: new Date() })
        .where(eq(users.id, req.params.id))
        .returning({ id: users.id });
      if (!u) throw notFound();
      await db.delete(sessions).where(eq(sessions.userId, u.id));
      await audit(db, req, { action: 'user.totp_reset', targetType: 'user', targetId: u.id });
      return { ok: true as const };
    },
  );
};
export default userRoutes;
