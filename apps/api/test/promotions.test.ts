import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { App } from '../src/app.ts';
import { sites, webhookDeliveries } from '../src/db/schema/core.ts';
import { hmacSha256Hex } from '../src/lib/crypto.ts';
import type { NoopJobs } from '../src/lib/jobs.ts';
import { renderMarkdown } from '../src/lib/markdown.ts';
import { signatureHeader } from '../src/services/webhooks.ts';
import { createKey, createSite, createUser, makeApp, multipart, resetDb, tinyPng } from './helpers.ts';

let app: App;
let jobs: NoopJobs;
beforeAll(async () => {
  ({ app, jobs } = await makeApp());
  await resetDb(app);
});
beforeEach(() => {
  jobs.sent.length = 0;
});
afterAll(() => app.close());

const hour = 3600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

async function setup() {
  const { site, section } = await createSite(app, { locales: ['fr', 'en'] });
  const { key } = await createKey(app, site.id);
  const admin = await createUser(app, 'super_admin');
  const create = (body: object) =>
    app.inject({ method: 'POST', url: '/v1/admin/promotions', headers: admin.write, payload: body });
  const promo = (title: string, extra: object = {}) => ({
    kind: 'poster',
    status: 'published',
    translations: [{ locale: 'fr', title }],
    placements: [{ siteId: site.id, sectionId: section!.id }],
    ...extra,
  });
  const read = (qs = '', headers: Record<string, string> = {}) =>
    app.inject({ url: `/v1/sites/${site.slug}/promotions${qs}`, headers: { 'x-bonplan-key': key, ...headers } });
  return { site, section: section!, key, admin, create, promo, read };
}

describe('public visibility', () => {
  it('shows only published items inside their window', async () => {
    const { create, promo, read } = await setup();
    for (const [title, extra] of [
      ['Visible', {}],
      ['Brouillon', { status: 'draft' }],
      ['En relecture', { status: 'in_review' }],
      ['Archivée', { status: 'archived' }],
      ['Future', { publishAt: at(hour) }],
      ['Expirée', { publishAt: at(-2 * hour), unpublishAt: at(-hour) }],
      ['Offre limitée', { publishAt: at(-hour), unpublishAt: at(hour) }],
    ] as const) {
      expect((await create(promo(title, extra))).statusCode, title).toBe(200);
    }
    const res = await read();
    expect(res.statusCode).toBe(200);
    expect(
      res
        .json()
        .items.map((i: { title: string }) => i.title)
        .sort(),
    ).toEqual(['Offre limitée', 'Visible']);
  });

  it('falls back to the default locale and paginates with an opaque cursor', async () => {
    const { create, promo, read } = await setup();
    await create(
      promo('Un', {
        translations: [
          { locale: 'fr', title: 'Un' },
          { locale: 'en', title: 'One' },
        ],
      }),
    );
    await create(promo('Deux'));
    await create(promo('Trois', { placements: [] })); // not placed: never public
    const page1 = await read('?locale=en&limit=1');
    expect(page1.json().items).toHaveLength(1);
    expect(page1.json().nextCursor).toBeTruthy();
    const page2 = await read(`?locale=en&limit=1&cursor=${page1.json().nextCursor}`);
    expect(page2.json().nextCursor).toBeNull();
    const all = [...page1.json().items, ...page2.json().items];
    expect(all.map((i: { title: string; locale: string }) => `${i.locale}:${i.title}`).sort()).toEqual([
      'en:One',
      'fr:Deux',
    ]);
    expect((await read('?cursor=garbage')).statusCode).toBe(400);
  });

  it('orders pinned first and filters by section', async () => {
    const { create, promo, read, site, admin } = await setup();
    const other = await app.inject({
      method: 'POST',
      url: `/v1/admin/sites/${site.id}/sections`,
      headers: admin.write,
      payload: { slug: 'zencard', type: 'promotions', titles: { fr: 'ZenCard' } },
    });
    const zen = other.json().id;
    await create(promo('Normale'));
    const pinned = (await create(promo('Épinglée'))).json();
    await app.inject({
      method: 'PUT',
      url: `/v1/admin/promotions/${pinned.id}`,
      headers: admin.write,
      payload: {
        ...promo('Épinglée'),
        placements: [{ siteId: site.id, sectionId: pinned.placements[0].sectionId, pinned: true }],
      },
    });
    await create(promo('Zen', { placements: [{ siteId: site.id, sectionId: zen }] }));
    expect((await read()).json().items.map((i: { title: string }) => i.title)[0]).toBe('Épinglée');
    expect((await read('?section=zencard')).json().items.map((i: { title: string }) => i.title)).toEqual(['Zen']);
  });

  it('sends ETag and honours If-None-Match', async () => {
    const { create, promo, read } = await setup();
    await create(promo('Cache'));
    const first = await read();
    expect(first.headers['cache-control']).toBe('public, max-age=60, stale-while-revalidate=600');
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^W\//);
    const second = await read('', { 'if-none-match': etag });
    expect(second.statusCode).toBe(304);
    expect(second.body).toBe('');
  });

  it('publishes one promotion to several sites', async () => {
    const a = await setup();
    const { site: b, section: bSection } = await createSite(app);
    const { key: bKey } = await createKey(app, b.id);
    const res = await a.create(
      a.promo('ZenCard partout', {
        placements: [
          { siteId: a.site.id, sectionId: a.section.id },
          { siteId: b.id, sectionId: bSection!.id },
        ],
      }),
    );
    expect(res.statusCode).toBe(200);
    const onB = await app.inject({ url: `/v1/sites/${b.slug}/promotions`, headers: { 'x-bonplan-key': bKey } });
    expect(onB.json().items.map((i: { title: string }) => i.title)).toEqual(['ZenCard partout']);
  });
});

describe('posters per language', () => {
  const upload = async (admin: Awaited<ReturnType<typeof createUser>>, background: string) => {
    const png = await sharp({ create: { width: 600, height: 800, channels: 3, background } })
      .png()
      .toBuffer();
    const form = multipart('file', 'affiche.png', 'image/png', png);
    const res = await app.inject({
      method: 'POST',
      url: '/v1/admin/assets',
      headers: { ...admin.write, 'content-type': form.contentType },
      payload: form.payload,
    });
    return res.json().id as string;
  };

  it('serves a language its own poster, and the main image otherwise', async () => {
    const { create, promo, read, admin } = await setup();
    const main = await upload(admin, '#1e88e5');
    const english = await upload(admin, '#43a047');
    const res = await create(
      promo('Affiche', {
        imageAssetId: main,
        translations: [
          { locale: 'fr', title: 'Affiche' },
          { locale: 'en', title: 'Poster', imageAssetId: english },
        ],
      }),
    );
    expect(res.statusCode).toBe(200);
    const en = res.json().translations.find((t: { locale: string }) => t.locale === 'en');
    expect(en.image.id).toBe(english);

    const urlOf = async (locale: string) => (await read(`?locale=${locale}`)).json().items[0].image.url as string;
    const enUrl = await urlOf('en');
    const frUrl = await urlOf('fr');
    expect(enUrl).not.toBe(frUrl);

    const bad = await create(
      promo('Bad', {
        translations: [{ locale: 'fr', title: 'Bad', imageAssetId: '01900000-0000-7000-8000-000000000000' }],
      }),
    );
    expect(bad.statusCode).toBe(422);
    expect(bad.json().errors[0].path).toBe('body.translations.0.imageAssetId');
  });
});

describe('machine translation (DeepL)', () => {
  it('is off without a key, translates through DeepL with one, and keeps empty texts', async () => {
    const { admin } = await setup();
    const post = (payload: object) =>
      app.inject({ method: 'POST', url: '/v1/admin/translate', headers: admin.write, payload });
    const status = async () => (await app.inject({ url: '/v1/admin/translate/status', headers: admin.get })).json();

    expect(await status()).toMatchObject({ available: false, usage: null });
    expect((await post({ texts: ['Bonjour'], source: 'fr', target: 'en' })).statusCode).toBe(503);

    const seen: { auth?: string; body: { text: string[]; source_lang: string; target_lang: string } }[] = [];
    const server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => {
        raw += c;
      });
      req.on('end', () => {
        if (req.url === '/v2/usage') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ character_count: 1234, character_limit: 1_000_000 }));
          return;
        }
        const body = JSON.parse(raw);
        seen.push({ auth: req.headers.authorization, body });
        if (body.text.includes('quota')) {
          res.writeHead(456).end();
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({ translations: body.text.map((t: string) => ({ text: `[${body.target_lang}] ${t}` })) }),
        );
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    app.ctx.config.DEEPL_API_KEY = 'test-key:fx';
    app.ctx.config.DEEPL_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      expect(await status()).toMatchObject({ available: true, usage: { used: 1234, limit: 1_000_000 } });
      const ok = await post({ texts: ['Bonjour', '', 'Offre'], source: 'fr', target: 'pt' });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().texts).toEqual(['[PT-PT] Bonjour', '', '[PT-PT] Offre']);
      expect(seen[0]).toEqual({
        auth: 'DeepL-Auth-Key test-key:fx',
        body: { text: ['Bonjour', 'Offre'], source_lang: 'FR', target_lang: 'PT-PT', preserve_formatting: true },
      });
      expect((await post({ texts: ['quota'], source: 'fr', target: 'en' })).json().code).toBe('translation_quota');
      expect((await post({ texts: ['x'], source: 'fr', target: 'fr' })).statusCode).toBe(400);
      // CSRF like every admin mutation.
      const noCsrf = await app.inject({
        method: 'POST',
        url: '/v1/admin/translate',
        headers: admin.get,
        payload: { texts: ['x'], source: 'fr', target: 'en' },
      });
      expect(noCsrf.statusCode).toBe(403);
    } finally {
      app.ctx.config.DEEPL_API_KEY = undefined;
      app.ctx.config.DEEPL_API_URL = undefined;
      server.close();
    }
  });
});

describe('page layout', () => {
  it('serves defaults, then the layout set in the admin, with texts per language', async () => {
    const { site, admin, read } = await setup();
    const first = await read();
    expect(first.json().page).toEqual({
      showCounter: true,
      showZencardButton: true,
      showCards: true,
      columns: 4,
      texts: {
        heroEyebrow: null,
        heroTitle: null,
        heroText: null,
        buttonLabel: null,
        sectionEyebrow: null,
        sectionTitle: null,
      },
    });

    const put = (settings: object) =>
      app.inject({
        method: 'PUT',
        url: `/v1/admin/sites/${site.id}/modules/promotions`,
        headers: admin.write,
        payload: { settings },
      });
    expect(
      (
        await put({
          page: {
            showCounter: false,
            columns: 3,
            texts: { fr: { heroTitle: '  Nos offres  ' }, en: { heroTitle: 'Deals' } },
          },
        })
      ).statusCode,
    ).toBe(200);
    // A form that only edits maxPerPage keeps the layout (settings are merged).
    expect((await put({ maxPerPage: 12 })).statusCode).toBe(200);
    expect((await put({ page: { columns: 5 } })).statusCode).toBe(400);

    const fr = (await read('?locale=fr')).json().page;
    expect(fr).toMatchObject({ showCounter: false, showZencardButton: true, columns: 3 });
    expect(fr.texts).toMatchObject({ heroTitle: 'Nos offres', heroText: null });
    expect((await read('?locale=en')).json().page.texts.heroTitle).toBe('Deals');
  });

  it('previews markdown exactly as the public API renders it', async () => {
    const { admin } = await setup();
    const md = '## Titre\n\n<script>x</script> **gras**';
    const res = await app.inject({
      method: 'POST',
      url: '/v1/admin/preview/markdown',
      headers: admin.write,
      payload: { markdown: md },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().html).toBe(renderMarkdown(md));
  });
});

describe('admin validation and safety', () => {
  it('sanitises markdown and refuses unsafe links', async () => {
    const { create, promo } = await setup();
    const res = await create(
      promo('XSS', {
        translations: [
          {
            locale: 'fr',
            title: 'XSS',
            bodyMd: '# Titre\n\n<script>alert(1)</script> [x](javascript:alert(1)) **ok**',
          },
        ],
      }),
    );
    const html = res.json().translations[0].bodyHtml as string;
    expect(html).not.toMatch(/<script|href="javascript:/i);
    expect(html).toContain('&lt;script&gt;'); // escaped as text, never markup
    expect(html).toContain('<h2>Titre</h2>');
    expect(html).toContain('<strong>ok</strong>');
    expect((await create(promo('Bad', { ctaUrl: 'javascript:alert(1)' }))).statusCode).toBe(400);
    expect((await create(promo('Bad', { ctaUrl: '//evil.test/x' }))).statusCode).toBe(400);
    expect(renderMarkdown('[a](https://x.test)')).toContain('rel="noopener noreferrer nofollow"');
  });

  it('refuses placements on another site’s section or a non-promotion section', async () => {
    const { create, promo, site } = await setup();
    const { section: foreign } = await createSite(app);
    const res = await create(promo('X', { placements: [{ siteId: site.id, sectionId: foreign!.id }] }));
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe('invalid_placement');
  });

  it('keeps editors inside their sites', async () => {
    const a = await setup();
    const { site: b, section: bSection } = await createSite(app);
    const editor = await createUser(app, 'editor', { siteIds: [a.site.id] });
    const asEditor = (method: 'POST' | 'PUT' | 'DELETE' | 'GET', url: string, payload?: object) =>
      app.inject({
        method,
        url,
        headers: method === 'GET' ? editor.get : editor.write,
        ...(payload ? { payload } : {}),
      });

    // Cannot place on a site outside the scope.
    const denied = await asEditor(
      'POST',
      '/v1/admin/promotions',
      a.promo('Hors périmètre', { placements: [{ siteId: b.id, sectionId: bSection!.id }] }),
    );
    expect(denied.statusCode).toBe(403);

    // A promotion only on site B is invisible to the editor.
    const onB = (await a.create(a.promo('Site B', { placements: [{ siteId: b.id, sectionId: bSection!.id }] }))).json();
    expect((await asEditor('GET', `/v1/admin/promotions/${onB.id}`)).statusCode).toBe(404);
    const list = await asEditor('GET', '/v1/admin/promotions');
    expect(list.json().items.map((p: { id: string }) => p.id)).not.toContain(onB.id);

    // A shared promotion: the editor edits it, but site B's placement survives.
    const shared = (
      await a.create(
        a.promo('Partagée', {
          placements: [
            { siteId: a.site.id, sectionId: a.section.id },
            { siteId: b.id, sectionId: bSection!.id },
          ],
        }),
      )
    ).json();
    const upd = await asEditor('PUT', `/v1/admin/promotions/${shared.id}`, a.promo('Partagée v2', { placements: [] }));
    expect(upd.statusCode).toBe(200);
    expect(upd.json().placements.map((p: { siteId: string }) => p.siteId)).toEqual([b.id]);
    expect((await asEditor('DELETE', `/v1/admin/promotions/${shared.id}`)).statusCode).toBe(404); // no longer on A
  });
});

describe('uploads', () => {
  it('re-encodes images to WebP/AVIF variants and strips metadata', async () => {
    const admin = await createUser(app, 'super_admin');
    const png = await tinyPng();
    expect((await sharp(png).metadata()).exif).toBeDefined();
    const form = multipart('file', 'affiche.png', 'image/png', png);
    const res = await app.inject({
      method: 'POST',
      url: '/v1/admin/assets',
      headers: { ...admin.write, 'content-type': form.contentType },
      payload: form.payload,
    });
    expect(res.statusCode).toBe(200);
    const asset = res.json();
    expect(asset).toMatchObject({ mime: 'image/webp', width: 1200, height: 800, scanStatus: 'skipped' });
    expect(asset.placeholder).toMatch(/^data:image\/webp;base64,/);
    expect(asset.variants.map((v: { format: string; width: number }) => `${v.format}${v.width}`).sort()).toEqual(
      ['avif1200', 'avif480', 'avif960', 'webp1200', 'webp480', 'webp960'].sort(),
    );
    const stored = Buffer.from(await (await fetch(asset.url)).arrayBuffer());
    const meta = await sharp(stored).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.exif).toBeUndefined();
  });

  it('trusts magic bytes, not names or browser MIME types', async () => {
    const admin = await createUser(app, 'super_admin');
    const send = (name: string, type: string, body: Buffer) => {
      const form = multipart('file', name, type, body);
      return app.inject({
        method: 'POST',
        url: '/v1/admin/assets',
        headers: { ...admin.write, 'content-type': form.contentType },
        payload: form.payload,
      });
    };
    expect((await send('photo.jpg', 'image/jpeg', Buffer.from('<?php system($_GET[1]); ?>'))).statusCode).toBe(415);
    expect((await send('doc.pdf', 'application/pdf', await tinyPng())).statusCode).toBe(415);
    expect((await send('page.html', 'image/png', Buffer.from('<html><script>x</script></html>'))).statusCode).toBe(415);
  });
});

describe('webhooks', () => {
  it('enqueues published / updated / unpublished per site and schedules future transitions', async () => {
    const { create, promo, site, admin } = await setup();
    await app.ctx.db
      .update(sites)
      .set({ revalidateWebhookUrl: 'https://site.test/api/revalidate' })
      .where(eq(sites.id, site.id));
    const created = (await create(promo('Webhook', { unpublishAt: at(hour) }))).json();
    const put = (body: object) =>
      app.inject({ method: 'PUT', url: `/v1/admin/promotions/${created.id}`, headers: admin.write, payload: body });
    await put(promo('Webhook v2', { unpublishAt: at(hour) }));
    await put(promo('Webhook v3', { status: 'archived' }));

    const rows = await app.ctx.db.select().from(webhookDeliveries).where(eq(webhookDeliveries.siteId, site.id));
    expect(rows.map((r) => r.event)).toEqual(['content.published', 'content.updated', 'content.unpublished']);
    expect(rows[0]!.payload).toMatchObject({
      site: site.slug,
      type: 'promotion',
      ids: [created.id],
      tags: [`bonplan:${site.slug}`, `bonplan:${site.slug}:promotions`, `bonplan:${site.slug}:promotion:${created.id}`],
    });
    expect(jobs.sent.filter((j) => j.queue === 'webhook-deliver')).toHaveLength(3);
    expect(jobs.sent.filter((j) => j.queue === 'content-transition').length).toBeGreaterThanOrEqual(1);
  });

  it('delivers with a verifiable signature and records failures', async () => {
    const { site } = await setup();
    let received: { sig: string; body: string } | undefined;
    let status = 500;
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received = { sig: String(req.headers['bonplan-signature']), body };
        res.statusCode = status;
        res.end();
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
    const secret = 'whsec_test';
    await app.ctx.db
      .update(sites)
      .set({ revalidateWebhookUrl: url, webhookSecretEnc: app.ctx.box.seal(secret) })
      .where(eq(sites.id, site.id));
    await app.ctx.events.enqueue(site.id, 'content.published', 'promotion', ['abc']);
    const [delivery] = await app.ctx.db.select().from(webhookDeliveries).where(eq(webhookDeliveries.siteId, site.id));

    await expect(app.ctx.events.deliver({ deliveryId: delivery!.id })).rejects.toThrow(/HTTP 500/);
    status = 204;
    await app.ctx.events.deliver({ deliveryId: delivery!.id });
    const [after] = await app.ctx.db.select().from(webhookDeliveries).where(eq(webhookDeliveries.id, delivery!.id));
    expect(after).toMatchObject({ status: 'delivered', attempts: 2, lastStatusCode: 204 });

    const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(received!.sig)!;
    expect(m[2]).toBe(hmacSha256Hex(secret, `${m[1]}.${received!.body}`));
    expect(signatureHeader('k', '{}', 1)).toBe(`t=1,v1=${hmacSha256Hex('k', '1.{}')}`);
    server.close();
  });
});
