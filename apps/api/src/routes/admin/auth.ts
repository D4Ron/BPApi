import { Admin } from '@kapi/bonplan-contracts';
import argon2 from 'argon2';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { generateSecret, generateURI, verify } from 'otplib';
import { sessions, users } from '../../db/schema/core.ts';
import { audit } from '../../lib/audit.ts';
import { randomToken, sha256 } from '../../lib/crypto.ts';
import { AppError } from '../../lib/errors.ts';
import { currentUser, loadAdminUser, sessionCookieName, totpRequiredFor } from '../../plugins/access.ts';

export const ARGON2_OPTS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
// Verified against when the email is unknown, so timing does not reveal which accounts exist.
const DUMMY_HASH = await argon2.hash('not-a-real-password', ARGON2_OPTS);

export async function verifyTotp(secret: string, token: string) {
  try {
    return (await verify({ secret, token, epochTolerance: 30 })).valid;
  } catch {
    return false;
  }
}

const auth: FastifyPluginAsyncZod = async (app) => {
  const { db, config, box } = app.ctx;
  const cookieName = sessionCookieName(config.COOKIE_SECURE);
  const tags = ['admin'];

  app.post(
    '/auth/login',
    {
      config: { access: { kind: 'login' }, rateLimit: { max: 10, timeWindow: '10 minutes' } },
      schema: { tags, summary: 'Connexion', body: Admin.LoginBody, response: { 200: Admin.Me } },
    },
    async (req, reply) => {
      const { email, password, totp } = req.body;
      const [u] = await db.select().from(users).where(sql`lower(${users.email}) = ${email.toLowerCase()}`);
      const ok = await argon2.verify(u?.passwordHash ?? DUMMY_HASH, password);
      if (!u || !ok || u.disabledAt) throw new AppError(401, 'invalid_credentials');
      if (u.totpEnabledAt && u.totpSecretEnc) {
        if (!totp) throw new AppError(401, 'totp_required');
        if (!(await verifyTotp(box.open(u.totpSecretEnc), totp))) throw new AppError(401, 'totp_invalid');
      }
      const token = randomToken(32);
      const csrfToken = randomToken(24);
      const expiresAt = new Date(Date.now() + config.SESSION_TTL_HOURS * 3600_000);
      await db.insert(sessions).values({
        id: sha256(token),
        userId: u.id,
        csrfToken,
        ipHash: req.ipHash,
        userAgent: req.headers['user-agent']?.slice(0, 300) ?? null,
        expiresAt,
      });
      await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, u.id));
      // Housekeeping: drop this user's expired sessions.
      await db.delete(sessions).where(and(eq(sessions.userId, u.id), sql`${sessions.expiresAt} < now()`));
      reply.setCookie(cookieName, token, {
        httpOnly: true,
        secure: config.COOKIE_SECURE,
        sameSite: 'lax',
        path: '/',
        expires: expiresAt,
      });
      const me = await loadAdminUser(app, u.id);
      req.actor = { kind: 'user', user: me!, sessionId: sha256(token), csrfToken };
      await audit(db, req, { action: 'auth.login', targetType: 'user', targetId: u.id });
      return toMe(me!, csrfToken, config);
    },
  );

  app.post(
    '/auth/logout',
    {
      config: { access: { kind: 'admin', allowWithoutTotp: true } },
      schema: { tags, summary: 'Déconnexion', response: { 200: Admin.Ok } },
    },
    async (req, reply) => {
      if (req.actor?.kind === 'user') await db.delete(sessions).where(eq(sessions.id, req.actor.sessionId));
      reply.clearCookie(cookieName, { path: '/' });
      return { ok: true as const };
    },
  );

  app.get(
    '/auth/me',
    {
      config: { access: { kind: 'admin', allowWithoutTotp: true } },
      schema: { tags, summary: 'Utilisateur connecté (+ jeton CSRF)', response: { 200: Admin.Me } },
    },
    async (req) => {
      const a = req.actor;
      if (a?.kind !== 'user') throw new AppError(401, 'unauthenticated');
      return toMe(a.user, a.csrfToken, config);
    },
  );

  app.post(
    '/auth/totp/setup',
    {
      config: { access: { kind: 'admin', allowWithoutTotp: true } },
      schema: { tags, summary: 'Démarrer l’enrôlement TOTP', response: { 200: Admin.TotpSetup } },
    },
    async (req) => {
      const user = currentUser(req);
      if (user.totpEnabled)
        throw new AppError(409, 'conflict', { detail: 'La double authentification est déjà active.' });
      const secret = generateSecret();
      // Stored sealed but not active until a code proves the app was set up.
      await db
        .update(users)
        .set({ totpSecretEnc: box.seal(secret) })
        .where(eq(users.id, user.id));
      return { secret, otpauthUrl: generateURI({ issuer: 'Bon Plan', label: user.email, secret }) };
    },
  );

  app.post(
    '/auth/totp/enable',
    {
      config: { access: { kind: 'admin', allowWithoutTotp: true }, rateLimit: { max: 10, timeWindow: '10 minutes' } },
      schema: {
        tags,
        summary: 'Activer TOTP avec un premier code',
        body: Admin.TotpEnableBody,
        response: { 200: Admin.Ok },
      },
    },
    async (req) => {
      const user = currentUser(req);
      const [u] = await db.select().from(users).where(eq(users.id, user.id));
      if (!u?.totpSecretEnc || u.totpEnabledAt) throw new AppError(409, 'conflict');
      if (!(await verifyTotp(box.open(u.totpSecretEnc), req.body.code))) throw new AppError(400, 'totp_invalid');
      await db.update(users).set({ totpEnabledAt: new Date(), updatedAt: new Date() }).where(eq(users.id, u.id));
      await audit(db, req, { action: 'auth.totp_enabled', targetType: 'user', targetId: u.id });
      return { ok: true as const };
    },
  );

  app.post(
    '/auth/totp/disable',
    {
      config: { access: { kind: 'admin', allowWithoutTotp: true }, rateLimit: { max: 10, timeWindow: '10 minutes' } },
      schema: {
        tags,
        summary: 'Désactiver sa double authentification (mot de passe requis)',
        body: Admin.TotpDisableBody,
        response: { 200: Admin.Ok },
      },
    },
    async (req) => {
      const user = currentUser(req);
      const [u] = await db.select().from(users).where(eq(users.id, user.id));
      if (!u || !(await argon2.verify(u.passwordHash, req.body.password))) {
        throw new AppError(401, 'invalid_credentials');
      }
      if (!u.totpEnabledAt) throw new AppError(409, 'conflict', { detail: 'La double authentification est inactive.' });
      if (totpRequiredFor(config, u)) {
        throw new AppError(409, 'conflict', {
          detail: 'La double authentification est obligatoire pour les super administrateurs.',
        });
      }
      await db
        .update(users)
        .set({ totpSecretEnc: null, totpEnabledAt: null, updatedAt: new Date() })
        .where(eq(users.id, u.id));
      await audit(db, req, { action: 'auth.totp_disabled', targetType: 'user', targetId: u.id });
      return { ok: true as const };
    },
  );

  app.post(
    '/auth/password',
    {
      config: { access: { kind: 'admin', allowWithoutTotp: true }, rateLimit: { max: 10, timeWindow: '10 minutes' } },
      schema: {
        tags,
        summary: 'Changer son mot de passe',
        body: Admin.ChangePasswordBody,
        response: { 200: Admin.Ok },
      },
    },
    async (req) => {
      const user = currentUser(req);
      const [u] = await db.select().from(users).where(eq(users.id, user.id));
      if (!u || !(await argon2.verify(u.passwordHash, req.body.currentPassword))) {
        throw new AppError(401, 'invalid_credentials');
      }
      await db
        .update(users)
        .set({ passwordHash: await argon2.hash(req.body.newPassword, ARGON2_OPTS), updatedAt: new Date() })
        .where(eq(users.id, u.id));
      // Sign out every other session.
      if (req.actor?.kind === 'user') {
        await db.delete(sessions).where(and(eq(sessions.userId, u.id), ne(sessions.id, req.actor.sessionId)));
      }
      await audit(db, req, { action: 'auth.password_changed', targetType: 'user', targetId: u.id });
      return { ok: true as const };
    },
  );
};

function toMe(
  u: NonNullable<Awaited<ReturnType<typeof loadAdminUser>>>,
  csrfToken: string,
  config: { ADMIN_TOTP_REQUIRED: boolean },
) {
  const totpRequired = totpRequiredFor(config, u);
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    siteIds: u.siteIds,
    totpEnabled: u.totpEnabled,
    totpRequired,
    totpSetupRequired: totpRequired && !u.totpEnabled,
    csrfToken,
  };
}

export default auth;
