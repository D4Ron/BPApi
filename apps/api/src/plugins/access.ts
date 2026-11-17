/**
 * Authentication and authorization, applied from each route's declared `config.access`.
 * "Authenticated never means authorized" (lesson from old Bonici): admin routes check role,
 * handlers check site scope with `assertSiteAccess`.
 */
import { and, eq, gt } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { Access, AdminUser } from '../context.ts';
import { apiKeys, sessions, userSites, users } from '../db/schema/core.ts';
import { hashIp, safeEqual, sha256 } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';

export const sessionCookieName = (secure: boolean) => (secure ? '__Host-bp_session' : 'bp_session');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function assertSiteAccess(req: FastifyRequest, siteId: string) {
  const a = req.actor;
  if (a?.kind !== 'user') throw new AppError(401, 'unauthenticated');
  if (a.user.role === 'super_admin') return;
  if (!a.user.siteIds.includes(siteId)) throw new AppError(403, 'forbidden');
}

export function currentUser(req: FastifyRequest): AdminUser {
  const a = req.actor;
  if (a?.kind !== 'user') throw new AppError(401, 'unauthenticated');
  return a.user;
}

export const isSuperAdmin = (req: FastifyRequest) =>
  req.actor?.kind === 'user' && req.actor.user.role === 'super_admin';

export async function loadAdminUser(app: FastifyInstance, userId: string): Promise<AdminUser | null> {
  const { db } = app.ctx;
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u || u.disabledAt) return null;
  const scope = await db.select({ siteId: userSites.siteId }).from(userSites).where(eq(userSites.userId, u.id));
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    siteIds: scope.map((s) => s.siteId),
    totpEnabled: u.totpEnabledAt !== null,
  };
}

export default fp(async (app: FastifyInstance) => {
  app.decorateRequest('actor', null);
  app.decorateRequest('publicSite', null);
  app.decorateRequest('ipHash', null);

  // Deny by default: an API route that does not declare its access cannot be registered.
  app.addHook('onRoute', (route) => {
    if (!route.url.startsWith('/v1/') && route.url !== '/v1') return;
    if (!route.config?.access) {
      throw new Error(`Route ${route.method} ${route.url} has no config.access declaration`);
    }
  });

  app.addHook('onRequest', async (req) => {
    req.ipHash = hashIp(app.ctx.config.IP_HASH_SALT, req.ip);
    const access = req.routeOptions.config?.access as Access | undefined;
    if (!access || access.kind === 'none' || access.kind === 'login') return;
    if (access.kind === 'public') return publicAuth(app, req, access);
    return adminAuth(app, req, access);
  });
});

async function publicAuth(app: FastifyInstance, req: FastifyRequest, access: Extract<Access, { kind: 'public' }>) {
  const raw = req.headers['x-bonplan-key'];
  const key = typeof raw === 'string' ? raw.trim() : '';
  if (!key) throw new AppError(401, 'missing_key');
  const row = key.startsWith('pk_') ? await app.ctx.sites.keyByHash(sha256(key)) : null;
  const now = new Date();
  if (row?.type !== 'publishable' || row.revokedAt || (row.expiresAt && row.expiresAt <= now)) {
    throw new AppError(401, 'invalid_key');
  }
  const slug = (req.params as { site?: string }).site ?? '';
  const site = await app.ctx.sites.bySlug(slug);
  if (!site || site.id !== row.siteId) throw new AppError(403, 'key_site_mismatch');
  const origin = req.headers.origin;
  // Browsers send Origin on cross-site requests; server-side renders (Next RSC, PHP) do not.
  if (origin && !site.allowedOrigins.includes(origin)) throw new AppError(403, 'origin_not_allowed');
  if (access.module && !(await app.ctx.modules.isEnabled(site.id, access.module))) {
    throw new AppError(404, 'not_found');
  }
  req.publicSite = site;
  req.actor = { kind: 'key', key: row };
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > 60_000) {
    row.lastUsedAt = now; // the cached row too, so we write at most once a minute per instance
    app.ctx.db
      .update(apiKeys)
      .set({ lastUsedAt: now })
      .where(eq(apiKeys.id, row.id))
      .catch((err) => req.log.warn({ err }, 'could not update key lastUsedAt'));
  }
}

async function adminAuth(app: FastifyInstance, req: FastifyRequest, access: Extract<Access, { kind: 'admin' }>) {
  const { db, config } = app.ctx;
  const token = req.cookies[sessionCookieName(config.COOKIE_SECURE)];
  if (!token) throw new AppError(401, 'unauthenticated');
  const sid = sha256(token);
  const [s] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, sid), gt(sessions.expiresAt, new Date())));
  if (!s) throw new AppError(401, 'unauthenticated');
  const user = await loadAdminUser(app, s.userId);
  if (!user) throw new AppError(401, 'unauthenticated');

  if (!SAFE_METHODS.has(req.method)) {
    const header = req.headers['x-csrf-token'];
    if (typeof header !== 'string' || !safeEqual(header, s.csrfToken)) throw new AppError(403, 'csrf_failed');
  }
  req.actor = { kind: 'user', user, sessionId: sid, csrfToken: s.csrfToken };

  if (user.role === 'super_admin' && !user.totpEnabled && !access.allowWithoutTotp) {
    throw new AppError(403, 'totp_setup_required');
  }
  if (access.role === 'super_admin' && user.role !== 'super_admin') throw new AppError(403, 'forbidden');

  if (Date.now() - s.lastSeenAt.getTime() > 5 * 60_000) {
    await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, sid));
  }
}
