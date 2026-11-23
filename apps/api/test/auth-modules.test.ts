import { eq } from 'drizzle-orm';
import { generate } from 'otplib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { App } from '../src/app.ts';
import { auditLog, users } from '../src/db/schema/core.ts';
import { ModuleService } from '../src/services/modules.ts';
import { createKey, createSite, createUser, makeApp, multipart, PASSWORD, resetDb, tinyPng } from './helpers.ts';

let app: App;
beforeAll(async () => {
  ({ app } = await makeApp());
  await resetDb(app);
});
afterAll(() => app.close());

const login = (payload: object) => app.inject({ method: 'POST', url: '/v1/admin/auth/login', payload });

describe('login', () => {
  it('rejects wrong credentials and demands TOTP when enrolled', async () => {
    const admin = await createUser(app, 'super_admin', { email: 'boss@example.test' });
    expect((await login({ email: 'boss@example.test', password: 'wrong-password' })).statusCode).toBe(401);
    expect((await login({ email: 'nobody@example.test', password: PASSWORD })).json().code).toBe('invalid_credentials');
    const noCode = await login({ email: 'BOSS@example.test', password: PASSWORD });
    expect(noCode.json().code).toBe('totp_required');
    expect((await login({ email: 'boss@example.test', password: PASSWORD, totp: '000000' })).json().code).toBe(
      'totp_invalid',
    );

    const ok = await login({ email: 'boss@example.test', password: PASSWORD, totp: await admin.totp() });
    expect(ok.statusCode).toBe(200);
    const cookie = ok.cookies.find((c) => c.name === 'bp_session');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('Lax');
    const me = await app.inject({ url: '/v1/admin/auth/me', cookies: { bp_session: cookie!.value } });
    expect(me.json()).toMatchObject({ email: 'boss@example.test', role: 'super_admin', totpEnabled: true });
    expect(me.json().csrfToken).toBe(ok.json().csrfToken);

    const out = await app.inject({
      method: 'POST',
      url: '/v1/admin/auth/logout',
      cookies: { bp_session: cookie!.value },
      headers: { 'x-csrf-token': ok.json().csrfToken },
    });
    expect(out.statusCode).toBe(200);
    expect((await app.inject({ url: '/v1/admin/auth/me', cookies: { bp_session: cookie!.value } })).statusCode).toBe(
      401,
    );
  });

  it('enrols a new super admin in TOTP', async () => {
    const admin = await createUser(app, 'super_admin', { totp: false });
    const setup = await app.inject({ method: 'POST', url: '/v1/admin/auth/totp/setup', headers: admin.write });
    expect(setup.statusCode).toBe(200);
    expect(setup.json().otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const bad = await app.inject({
      method: 'POST',
      url: '/v1/admin/auth/totp/enable',
      headers: admin.write,
      payload: { code: '123456' },
    });
    expect(bad.statusCode).toBe(400);
    const code = await generate({ secret: setup.json().secret });
    const enable = await app.inject({
      method: 'POST',
      url: '/v1/admin/auth/totp/enable',
      headers: admin.write,
      payload: { code },
    });
    expect(enable.statusCode).toBe(200);
    expect((await app.inject({ url: '/v1/admin/sites', headers: admin.get })).statusCode).toBe(200);
    const [u] = await app.ctx.db.select().from(users).where(eq(users.id, admin.user.id));
    expect(u!.totpSecretEnc).not.toContain(setup.json().secret); // sealed at rest
  });

  it('signs in without a code when 2FA is off, and lets users turn it off with their password', async () => {
    await createUser(app, 'super_admin', { email: 'plain@example.test', totp: false });
    expect((await login({ email: 'plain@example.test', password: PASSWORD })).statusCode).toBe(200);

    const admin = await createUser(app, 'super_admin', { email: 'twofa@example.test' });
    const disable = (password: string) =>
      app.inject({ method: 'POST', url: '/v1/admin/auth/totp/disable', headers: admin.write, payload: { password } });
    expect((await disable('wrong-password')).statusCode).toBe(401);

    app.ctx.config.ADMIN_TOTP_REQUIRED = true;
    try {
      expect((await disable(PASSWORD)).statusCode).toBe(409); // mandatory for super admins then
    } finally {
      app.ctx.config.ADMIN_TOTP_REQUIRED = false;
    }

    expect((await disable(PASSWORD)).statusCode).toBe(200);
    expect((await disable(PASSWORD)).statusCode).toBe(409); // already off
    const [u] = await app.ctx.db.select().from(users).where(eq(users.id, admin.user.id));
    expect(u).toMatchObject({ totpSecretEnc: null, totpEnabledAt: null });
    expect((await login({ email: 'twofa@example.test', password: PASSWORD })).statusCode).toBe(200);
    const [entry] = await app.ctx.db.select().from(auditLog).where(eq(auditLog.action, 'auth.totp_disabled'));
    expect(entry?.targetId).toBe(admin.user.id);
  });
});

describe('modules', () => {
  it('lists the registry', async () => {
    const admin = await createUser(app, 'super_admin');
    await createSite(app);
    const res = await app.inject({ url: '/v1/admin/modules', headers: admin.get });
    expect(res.statusCode).toBe(200);
    const byKey = Object.fromEntries(res.json().map((m: { key: string }) => [m.key, m]));
    expect(Object.keys(byKey)).toEqual(['promotions', 'articles']);
    expect(byKey.promotions.status).toBe('available');
    expect(byKey.promotions.settingsJsonSchema.properties.maxPerPage).toMatchObject({ default: 24 });
  });

  it('refuses to enable a planned module or one whose dependency is off', async () => {
    // No real module is planned today, so check the rules on stand-ins.
    const stub = (key: string, status: 'available' | 'planned', dependsOn: string[] = []) => ({
      key,
      name: key,
      description: '',
      status,
      dependsOn,
      sectionTypes: [],
      settingsSchema: z.object({}),
      publicSettings: () => ({}),
    });
    const svc = new ModuleService(app.ctx.db, [
      stub('base', 'available'),
      stub('later', 'planned'),
      stub('addon', 'available', ['base']),
    ]);
    const admin = await createUser(app, 'super_admin');
    const { site } = await createSite(app);
    await expect(svc.update(site.id, 'later', { enabled: true }, admin.user.id)).rejects.toMatchObject({
      code: 'module_unavailable',
    });
    await expect(svc.update(site.id, 'addon', { enabled: true }, admin.user.id)).rejects.toMatchObject({
      code: 'module_dependency',
    });
    await svc.update(site.id, 'base', { enabled: true }, admin.user.id);
    await svc.update(site.id, 'addon', { enabled: true }, admin.user.id);
    await expect(svc.update(site.id, 'base', { enabled: false }, admin.user.id)).rejects.toMatchObject({
      code: 'module_dependency',
    });
    expect((await svc.forSite(site.id)).get('later')?.enabled).toBe(false);
  });

  it('validates settings and gates the public API', async () => {
    const admin = await createUser(app, 'super_admin');
    const { site } = await createSite(app);
    const { key } = await createKey(app, site.id);
    const put = (k: string, payload: object) =>
      app.inject({ method: 'PUT', url: `/v1/admin/sites/${site.id}/modules/${k}`, headers: admin.write, payload });

    expect((await put('promotions', { settings: { maxPerPage: 0 } })).statusCode).toBe(400);
    expect((await put('nope', { enabled: true })).statusCode).toBe(404);

    const settings = await put('promotions', { settings: { maxPerPage: 2 } });
    expect(settings.json()).toMatchObject({ enabled: true, settings: { maxPerPage: 2 } });
    const pub = await app.inject({ url: `/v1/sites/${site.slug}`, headers: { 'x-bonplan-key': key } });
    expect(pub.json().modules.promotions).toEqual({ enabled: true, publicSettings: { maxPerPage: 2 } });
    expect(pub.json().modules.articles.enabled).toBe(false);

    expect((await put('promotions', { enabled: false })).statusCode).toBe(200);
    expect(
      (await app.inject({ url: `/v1/sites/${site.slug}/promotions`, headers: { 'x-bonplan-key': key } })).statusCode,
    ).toBe(404);
    const sections = await app.inject({ url: `/v1/sites/${site.slug}/sections`, headers: { 'x-bonplan-key': key } });
    expect(sections.json().items).toEqual([]); // promotions section hidden while its module is off

    const create = await app.inject({
      method: 'POST',
      url: `/v1/admin/sites/${site.id}/sections`,
      headers: admin.write,
      payload: { slug: 'offres', type: 'promotions', titles: { fr: 'Offres' } },
    });
    expect(create.json().code).toBe('module_disabled');

    const actions = (await app.ctx.db.select().from(auditLog)).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['module.settings', 'module.disable']));
  });

  it('serves link sections and merges titles by locale', async () => {
    const admin = await createUser(app, 'super_admin');
    const { site } = await createSite(app, { routeBase: '/bon-plan' });
    const { key } = await createKey(app, site.id);
    const link = await app.inject({
      method: 'POST',
      url: `/v1/admin/sites/${site.id}/sections`,
      headers: admin.write,
      payload: {
        slug: 'carriere',
        type: 'link',
        titles: { fr: 'Carrière', en: 'Careers' },
        linkUrl: '/carriere',
        position: 5,
      },
    });
    expect(link.statusCode).toBe(200);
    const bad = await app.inject({
      method: 'POST',
      url: `/v1/admin/sites/${site.id}/sections`,
      headers: admin.write,
      payload: { slug: 'evil', type: 'link', titles: { fr: 'X' }, linkUrl: 'javascript:alert(1)' },
    });
    expect(bad.statusCode).toBe(400);
    const res = await app.inject({
      url: `/v1/sites/${site.slug}/sections?locale=en`,
      headers: { 'x-bonplan-key': key },
    });
    expect(res.json()).toEqual({
      locale: 'en',
      items: [
        {
          slug: 'bons-plans',
          type: 'promotions',
          title: 'Deals',
          position: 0,
          href: '/bon-plan/bons-plans',
          external: false,
        },
        { slug: 'carriere', type: 'link', title: 'Careers', position: 5, href: '/carriere', external: false },
      ],
    });
  });
});

describe('api keys', () => {
  it('shows a key once and stores only its hash', async () => {
    const admin = await createUser(app, 'super_admin');
    const { site } = await createSite(app);
    const res = await app.inject({
      method: 'POST',
      url: `/v1/admin/sites/${site.id}/keys`,
      headers: admin.write,
      payload: { name: 'Diwa prod', type: 'publishable' },
    });
    expect(res.statusCode).toBe(200);
    const { secret, key } = res.json();
    expect(secret).toMatch(/^pk_live_[0-9A-Za-z]{32}$/);
    expect(key.prefix).toBe(secret.slice(0, 12));
    const list = await app.inject({ url: `/v1/admin/sites/${site.id}/keys`, headers: admin.get });
    expect(JSON.stringify(list.json())).not.toContain(secret);
    expect((await app.inject({ url: `/v1/sites/${site.slug}`, headers: { 'x-bonplan-key': secret } })).statusCode).toBe(
      200,
    );
    // The admin sees the site as connected once a public read used the key.
    const siteInfo = async () => (await app.inject({ url: `/v1/admin/sites/${site.id}`, headers: admin.get })).json();
    let conn = (await siteInfo()).connection;
    for (let i = 0; i < 20 && !conn.lastApiCallAt; i++) {
      await new Promise((r) => setTimeout(r, 50)); // lastUsedAt is written in the background
      conn = (await siteInfo()).connection;
    }
    expect(conn.activeKeys).toBe(1);
    expect(conn.lastApiCallAt).toBeTruthy();
    await app.inject({ method: 'POST', url: `/v1/admin/keys/${key.id}/revoke`, headers: admin.write });
    expect((await siteInfo()).connection.activeKeys).toBe(0);
    expect((await app.inject({ url: `/v1/sites/${site.slug}`, headers: { 'x-bonplan-key': secret } })).statusCode).toBe(
      401,
    );
  });
});

describe('site branding', () => {
  it('stores colours lower-case, validates them, and only accepts an uploaded image as logo', async () => {
    const admin = await createUser(app, 'super_admin');
    const { site } = await createSite(app);
    const patch = (payload: object) =>
      app.inject({ method: 'PATCH', url: `/v1/admin/sites/${site.id}`, headers: admin.write, payload });

    expect((await patch({ brandColor: 'blue' })).statusCode).toBe(400);
    expect((await patch({ logoAssetId: '0190a000-0000-7000-8000-000000000000' })).statusCode).toBe(422);

    const form = multipart('file', 'logo.png', 'image/png', await tinyPng());
    const logo = await app.inject({
      method: 'POST',
      url: '/v1/admin/assets',
      headers: { ...admin.write, 'content-type': form.contentType },
      payload: form.payload,
    });
    const res = await patch({ brandColor: '#C3102F', brandAccent: '#1a1a1a', logoAssetId: logo.json().id });
    expect(res.statusCode).toBe(200);
    expect(res.json().branding).toMatchObject({
      color: '#c3102f',
      accent: '#1a1a1a',
      logoAssetId: logo.json().id,
      logoUrl: expect.stringContaining('.webp'),
    });
    const cleared = await patch({ brandColor: null, logoAssetId: null });
    expect(cleared.json().branding).toMatchObject({ color: null, accent: '#1a1a1a', logoUrl: null });
  });
});
