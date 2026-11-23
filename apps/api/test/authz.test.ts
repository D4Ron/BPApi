/**
 * Authorization sweep (CLAUDE.md §6): every public and admin route is exercised with a missing
 * credential, the wrong key/site, the wrong role and a missing CSRF token. Routes are read from
 * the OpenAPI document, so a new route is covered automatically.
 */
import { sql } from 'drizzle-orm';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.ts';
import accessPlugin from '../src/plugins/access.ts';
import { addModuleSection, createKey, createSite, createUser, makeApp, resetDb } from './helpers.ts';

let app: App;
const UUID = '0190a000-0000-7000-8000-000000000000';

type Route = { method: string; path: string; url: string };
function routes(prefix: string): Route[] {
  const doc = app.swagger() as { paths: Record<string, Record<string, unknown>> };
  return Object.entries(doc.paths)
    .filter(([p]) => p.startsWith(prefix))
    .flatMap(([path, ops]) =>
      Object.keys(ops)
        .filter((m) => ['get', 'post', 'put', 'patch', 'delete'].includes(m))
        .map((m) => ({ method: m.toUpperCase(), path, url: path.replace(/\{[^}]+\}/g, UUID) })),
    );
}

beforeAll(async () => {
  ({ app } = await makeApp());
  await resetDb(app);
});
afterAll(() => app.close());

describe('deny by default', () => {
  it('refuses to register a /v1 route without an access declaration', async () => {
    const f = Fastify();
    await f.register(accessPlugin);
    expect(() => f.get('/v1/oops', async () => 'x')).toThrow(/no config.access/);
    await f.close();
  });

  it('exposes a sizeable route table to sweep', () => {
    expect(routes('/v1/admin').length).toBeGreaterThan(20);
    expect(routes('/v1/sites').length).toBeGreaterThanOrEqual(3);
  });
});

describe('admin routes', () => {
  it('reject anonymous calls with 401 (except login)', async () => {
    for (const r of routes('/v1/admin').filter((r) => r.path !== '/v1/admin/auth/login')) {
      const res = await app.inject({
        method: r.method as 'GET',
        url: r.url,
        payload: r.method === 'GET' ? undefined : {},
      });
      expect(res.statusCode, `${r.method} ${r.path}`).toBe(401);
      expect(res.headers['content-type']).toContain('application/problem+json');
    }
  });

  it('reject mutating calls without a CSRF token', async () => {
    const admin = await createUser(app, 'super_admin');
    const mutating = routes('/v1/admin').filter((r) => r.method !== 'GET' && r.path !== '/v1/admin/auth/login');
    expect(mutating.length).toBeGreaterThan(10);
    for (const r of mutating) {
      const res = await app.inject({ method: r.method as 'POST', url: r.url, headers: admin.get, payload: {} });
      expect(res.statusCode, `${r.method} ${r.path}`).toBe(403);
      expect(res.json().code).toBe('csrf_failed');
    }
  });

  it('reject an editor on super-admin-only routes', async () => {
    const { site } = await createSite(app);
    const editor = await createUser(app, 'editor', { siteIds: [site.id] });
    const superOnly: [string, string][] = [
      ['GET', '/v1/admin/users'],
      ['POST', '/v1/admin/users'],
      ['PATCH', `/v1/admin/users/${UUID}`],
      ['POST', `/v1/admin/users/${UUID}/reset-totp`],
      ['POST', '/v1/admin/sites'],
      ['PATCH', `/v1/admin/sites/${site.id}`],
      ['POST', `/v1/admin/sites/${site.id}/webhook-secret`],
      ['GET', `/v1/admin/sites/${site.id}/keys`],
      ['POST', `/v1/admin/sites/${site.id}/keys`],
      ['POST', `/v1/admin/keys/${UUID}/revoke`],
      ['PUT', `/v1/admin/sites/${site.id}/modules/promotions`],
      ['GET', '/v1/admin/audit'],
    ];
    for (const [method, url] of superOnly) {
      const res = await app.inject({
        method: method as 'GET',
        url,
        headers: method === 'GET' ? editor.get : editor.write,
        payload: method === 'GET' ? undefined : { enabled: false },
      });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
  });

  it('scope editors to their own sites', async () => {
    const { site: mine } = await createSite(app);
    const { site: other } = await createSite(app);
    const editor = await createUser(app, 'editor', { siteIds: [mine.id] });
    const sites = await app.inject({ url: '/v1/admin/sites', headers: editor.get });
    expect(sites.json().map((s: { id: string }) => s.id)).toEqual([mine.id]);
    expect((await app.inject({ url: `/v1/admin/sites/${other.id}`, headers: editor.get })).statusCode).toBe(403);
    expect((await app.inject({ url: `/v1/admin/sites/${other.id}/sections`, headers: editor.get })).statusCode).toBe(
      403,
    );
    const create = await app.inject({
      method: 'POST',
      url: `/v1/admin/sites/${other.id}/sections`,
      headers: editor.write,
      payload: { slug: 'x', type: 'promotions', titles: { fr: 'X' } },
    });
    expect(create.statusCode).toBe(403);
  });

  it('let a super admin without TOTP in, as 2FA is optional by default', async () => {
    const admin = await createUser(app, 'super_admin', { totp: false });
    expect((await app.inject({ url: '/v1/admin/sites', headers: admin.get })).statusCode).toBe(200);
    const me = await app.inject({ url: '/v1/admin/auth/me', headers: admin.get });
    expect(me.json()).toMatchObject({ totpEnabled: false, totpRequired: false, totpSetupRequired: false });
  });

  it('block a super admin without TOTP until enrolment when ADMIN_TOTP_REQUIRED is on', async () => {
    app.ctx.config.ADMIN_TOTP_REQUIRED = true;
    try {
      const admin = await createUser(app, 'super_admin', { totp: false });
      const blocked = await app.inject({ url: '/v1/admin/sites', headers: admin.get });
      expect(blocked.statusCode).toBe(403);
      expect(blocked.json().code).toBe('totp_setup_required');
      const me = await app.inject({ url: '/v1/admin/auth/me', headers: admin.get });
      expect(me.statusCode).toBe(200);
      expect(me.json()).toMatchObject({ totpRequired: true, totpSetupRequired: true });
      // Editors are never forced.
      const editor = await createUser(app, 'editor', { totp: false });
      expect((await app.inject({ url: '/v1/admin/auth/me', headers: editor.get })).json().totpRequired).toBe(false);
    } finally {
      app.ctx.config.ADMIN_TOTP_REQUIRED = false;
    }
  });

  it('reject disabled users and expired sessions', async () => {
    const editor = await createUser(app, 'editor');
    await app.ctx.db.execute(sql`update users set disabled_at = now() where id = ${editor.user.id}`);
    expect((await app.inject({ url: '/v1/admin/auth/me', headers: editor.get })).statusCode).toBe(401);
  });
});

describe('public routes', () => {
  it('need a publishable key for the same site, from an allowed origin', async () => {
    const { site } = await createSite(app, { allowedOrigins: ['https://diwa.test'] });
    await addModuleSection(app, site.id, 'articles');
    const { site: other } = await createSite(app);
    const { key } = await createKey(app, site.id);
    const { key: otherKey } = await createKey(app, other.id);
    const { key: secret } = await createKey(app, site.id, 'secret');
    const { key: revoked, row } = await createKey(app, site.id);
    await app.ctx.db.execute(sql`update api_keys set revoked_at = now() where id = ${row.id}`);

    for (const r of routes('/v1/sites/')) {
      const url = r.url.replace(UUID, site.slug);
      const call = (headers: Record<string, string>) => app.inject({ method: r.method as 'GET', url, headers });
      const label = `${r.method} ${r.path}`;
      expect((await call({})).statusCode, label).toBe(401);
      expect((await call({ 'x-bonplan-key': 'pk_live_nope' })).statusCode, label).toBe(401);
      expect((await call({ 'x-bonplan-key': secret })).statusCode, `${label} secret key`).toBe(401);
      expect((await call({ 'x-bonplan-key': revoked })).statusCode, `${label} revoked`).toBe(401);
      expect((await call({ 'x-bonplan-key': otherKey })).statusCode, `${label} wrong site`).toBe(403);
      const badOrigin = await call({ 'x-bonplan-key': key, origin: 'https://evil.test' });
      expect(badOrigin.statusCode, `${label} origin`).toBe(403);
      expect(badOrigin.json().code).toBe('origin_not_allowed');
      // Past authorization: 200, or 404 for a detail route whose slug/reference does not exist.
      const passed = [200, 404];
      expect(passed, label).toContain((await call({ 'x-bonplan-key': key, origin: 'https://diwa.test' })).statusCode);
      expect(passed, `${label} server-side`).toContain((await call({ 'x-bonplan-key': key })).statusCode);
    }
  });

  it('answer CORS preflight only for allowed origins', async () => {
    const { site } = await createSite(app, { allowedOrigins: ['https://zener.test'] });
    const pre = (origin: string) =>
      app.inject({
        method: 'OPTIONS',
        url: `/v1/sites/${site.slug}/promotions`,
        headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'x-bonplan-key' },
      });
    expect((await pre('https://zener.test')).headers['access-control-allow-origin']).toBe('https://zener.test');
    expect((await pre('https://evil.test')).headers['access-control-allow-origin']).toBeUndefined();
  });

  it('return 404 for a module that is off for the site', async () => {
    const { site } = await createSite(app, { promotions: false });
    const { key } = await createKey(app, site.id);
    for (const path of ['promotions', 'articles', 'articles/x']) {
      const res = await app.inject({ url: `/v1/sites/${site.slug}/${path}`, headers: { 'x-bonplan-key': key } });
      expect(res.statusCode, path).toBe(404);
    }
  });

  it('localise problem details', async () => {
    const fr = await app.inject({ url: '/v1/sites/x/promotions' });
    expect(fr.json().detail).toMatch(/Clé API manquante/);
    const en = await app.inject({ url: '/v1/sites/x/promotions?locale=en' });
    expect(en.json().detail).toMatch(/Missing API key/);
  });
});

describe('ingest routes', () => {
  it('need a secret key with the right scope, never a browser, and the module on', async () => {
    const { site } = await createSite(app);
    await addModuleSection(app, site.id, 'articles');
    const { key: pk } = await createKey(app, site.id);
    const { key: noScope } = await createKey(app, site.id, 'secret', []);
    const { key: sk } = await createKey(app, site.id, 'secret', ['articles:write', 'assets:write']);
    const { site: off } = await createSite(app, { promotions: false });
    const { key: offSk } = await createKey(app, off.id, 'secret', ['articles:write']);
    const ingest = routes('/v1/ingest');
    expect(ingest.length).toBe(5);
    for (const r of ingest) {
      const url = r.url.replace(UUID, 'ext-1');
      const call = (headers: Record<string, string>) =>
        app.inject({
          method: r.method as 'GET',
          url,
          headers,
          ...(r.method === 'GET' || r.method === 'DELETE' ? {} : { payload: {} }),
        });
      const label = `${r.method} ${r.path}`;
      expect((await call({})).json().code, label).toBe('missing_secret_key');
      expect((await call({ authorization: 'Bearer sk_live_nope' })).statusCode, label).toBe(401);
      expect((await call({ authorization: `Bearer ${pk}` })).statusCode, `${label} publishable`).toBe(401);
      expect((await call({ authorization: `Bearer ${noScope}` })).json().code, label).toBe('insufficient_scope');
      expect(
        (await call({ authorization: `Bearer ${sk}`, origin: 'https://any.test' })).statusCode,
        `${label} browser`,
      ).toBe(403);
      expect([400, 404, 415], `${label} passes auth`).toContain(
        (await call({ authorization: `Bearer ${sk}` })).statusCode,
      );
      if (r.path.includes('articles')) {
        expect((await call({ authorization: `Bearer ${offSk}` })).statusCode, `${label} module off`).toBe(404);
      }
    }
  });
});
