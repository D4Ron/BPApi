import { createServer } from 'node:net';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { App } from '../src/app.ts';
import { auditLog } from '../src/db/schema/core.ts';
import { ClamAV } from '../src/lib/clamav.ts';
import type { NoopJobs } from '../src/lib/jobs.ts';
import { tenders } from '../src/modules/tenders/schema.ts';
import {
  addModuleSection,
  createKey,
  createSite,
  createUser,
  makeApp,
  multipart,
  resetDb,
  tinyPng,
} from './helpers.ts';

let app: App;
let jobs: NoopJobs;
// A fake antivirus: anything containing the EICAR marker is "infected".
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const fakeAv = {
  scan: async (buf: Buffer) =>
    buf.includes(Buffer.from('EICAR-STANDARD'))
      ? { infected: true as const, signature: 'Eicar-Signature' }
      : { infected: false as const },
  ping: async () => {},
};

beforeAll(async () => {
  ({ app, jobs } = await makeApp({ av: fakeAv }));
  await resetDb(app);
});
beforeEach(() => {
  jobs.sent.length = 0;
});
afterAll(() => app.close());

const hour = 3600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

async function setup() {
  const { site } = await createSite(app, { locales: ['fr', 'en'] });
  const articlesSection = await addModuleSection(app, site.id, 'articles');
  const tendersSection = await addModuleSection(app, site.id, 'tenders');
  const { key } = await createKey(app, site.id);
  const admin = await createUser(app, 'super_admin');
  const pub = (path: string) => app.inject({ url: `/v1/sites/${site.slug}${path}`, headers: { 'x-bonplan-key': key } });
  return { site, key, admin, articlesSection, tendersSection, pub };
}

describe('articles', () => {
  it('lists visible articles and serves one by slug in any of the site languages', async () => {
    const { site, admin, articlesSection, pub } = await setup();
    const create = (body: object) =>
      app.inject({ method: 'POST', url: '/v1/admin/articles', headers: admin.write, payload: body });
    const res = await create({
      status: 'published',
      author: 'Équipe Kapi',
      translations: [
        { locale: 'fr', title: 'Formation gratuite Excel RH', bodyMd: '## Programme\n\n- Tableaux croisés' },
        { locale: 'en', title: 'Free Excel HR training' },
      ],
      placements: [{ siteId: site.id, sectionId: articlesSection.id }],
    });
    expect(res.statusCode).toBe(200);
    await create({
      status: 'draft',
      translations: [{ locale: 'fr', title: 'Brouillon' }],
      placements: [{ siteId: site.id, sectionId: articlesSection.id }],
    });

    const list = await pub('/articles?locale=en');
    expect(list.json().items.map((i: { title: string }) => i.title)).toEqual(['Free Excel HR training']);
    expect(list.json().items[0]).not.toHaveProperty('bodyHtml');

    const one = await pub('/articles/formation-gratuite-excel-rh?locale=en');
    expect(one.statusCode).toBe(200);
    expect(one.json()).toMatchObject({ title: 'Free Excel HR training', author: 'Équipe Kapi', locale: 'en' });
    const fr = await pub('/articles/free-excel-hr-training');
    expect(fr.json()).toMatchObject({ locale: 'fr', bodyHtml: expect.stringContaining('<h2>Programme</h2>') });
    expect((await pub('/articles/brouillon')).statusCode).toBe(404);
    expect((await pub('/articles/nope')).statusCode).toBe(404);
  });

  it('suffixes a derived slug that is taken and refuses an explicit one', async () => {
    const { admin } = await setup();
    const create = (t: object) =>
      app.inject({ method: 'POST', url: '/v1/admin/articles', headers: admin.write, payload: { translations: [t] } });
    expect((await create({ locale: 'fr', title: 'Même titre' })).json().translations[0].slug).toBe('meme-titre');
    expect((await create({ locale: 'fr', title: 'Même titre' })).json().translations[0].slug).toBe('meme-titre-2');
    expect((await create({ locale: 'fr', title: 'Autre', slug: 'meme-titre' })).statusCode).toBe(409);
  });
});

describe('tenders', () => {
  it('shows offline reply details and turns open into evaluating at the deadline', async () => {
    const { site, admin, tendersSection, pub } = await setup();
    await app.inject({
      method: 'PUT',
      url: `/v1/admin/sites/${site.id}/modules/tenders`,
      headers: admin.write,
      payload: { settings: { defaultSubmissionEmail: 'offres@kapi.test', showReference: true } },
    });
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
    const form = multipart('file', 'cahier.pdf', 'application/pdf', pdf);
    const doc = await app.inject({
      method: 'POST',
      url: '/v1/admin/assets',
      headers: { ...admin.write, 'content-type': form.contentType },
      payload: form.payload,
    });
    expect(doc.statusCode).toBe(200);

    const create = (body: object) =>
      app.inject({ method: 'POST', url: '/v1/admin/tenders', headers: admin.write, payload: body });
    const base = {
      status: 'published',
      ownerSiteId: site.id,
      placements: [{ siteId: site.id, sectionId: tendersSection.id }],
    };
    const open = await create({
      ...base,
      reference: 'AO-2026-001',
      location: 'Lomé',
      deadline: at(48 * hour),
      documentAssetIds: [doc.json().id],
      translations: [
        { locale: 'fr', title: 'Fourniture de matériel', submissionInstructions: 'Dépôt sous pli fermé.' },
      ],
    });
    expect(open.statusCode).toBe(200);
    expect(
      jobs.sent.some((j) => j.queue === 'content-transition' && (j.data as { kind: string }).kind === 'deadline'),
    ).toBe(true);
    await create({
      ...base,
      reference: 'AO-2026-002',
      deadline: at(-hour),
      translations: [{ locale: 'fr', title: 'Échue' }],
    });
    expect(
      (await create({ ...base, reference: 'AO-2026-001', translations: [{ locale: 'fr', title: 'Doublon' }] }))
        .statusCode,
    ).toBe(409);

    const all = await pub('/tenders');
    const phases = Object.fromEntries(
      all.json().items.map((t: { reference: string; phase: string }) => [t.reference, t.phase]),
    );
    expect(phases).toEqual({ 'AO-2026-001': 'open', 'AO-2026-002': 'evaluating' });
    expect((await pub('/tenders?phase=open')).json().items).toHaveLength(1);

    const one = await pub('/tenders/AO-2026-001');
    expect(one.json()).toMatchObject({
      issuer: { slug: site.slug },
      location: 'Lomé',
      submission: { email: 'offres@kapi.test', url: null, instructions: 'Dépôt sous pli fermé.' },
      documents: [{ mime: 'application/pdf', name: 'cahier.pdf' }],
    });

    // The scheduled job persists the phase change once the deadline is reached.
    const id = open.json().id;
    const deadline = new Date(Date.now() - 1000);
    await app.ctx.db.update(tenders).set({ deadline }).where(eq(tenders.id, id));
    await app.ctx.events.runTransition({ contentType: 'tender', id, kind: 'deadline', at: deadline.toISOString() });
    const [row] = await app.ctx.db.select().from(tenders).where(eq(tenders.id, id));
    expect(row!.phase).toBe('evaluating');
  });

  it('lets an editor manage tenders their site issues, not others', async () => {
    const { site } = await setup();
    const { site: other } = await createSite(app);
    const editor = await createUser(app, 'editor', { siteIds: [site.id] });
    const body = (ownerSiteId: string, reference: string) => ({
      ownerSiteId,
      reference,
      translations: [{ locale: 'fr', title: reference }],
    });
    const post = (b: object) =>
      app.inject({ method: 'POST', url: '/v1/admin/tenders', headers: editor.write, payload: b });
    expect((await post(body(other.id, 'X-1'))).statusCode).toBe(403);
    const mine = await post(body(site.id, 'M-1'));
    expect(mine.statusCode).toBe(200);
    expect((await app.inject({ url: `/v1/admin/tenders/${mine.json().id}`, headers: editor.get })).statusCode).toBe(
      200,
    );
  });
});

describe('ingestion', () => {
  async function ingestSetup(opts: { autoPublish?: boolean } = {}) {
    const s = await setup();
    if (opts.autoPublish)
      await app.ctx.db.execute(sql`update sites set auto_publish_ingested = true where id = ${s.site.id}`);
    app.ctx.sites.invalidate();
    const { key: sk } = await createKey(app, s.site.id, 'secret', ['articles:write', 'assets:write']);
    const auth = { authorization: `Bearer ${sk}` };
    const ingest = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, payload?: object, headers = {}) =>
      app.inject({
        method,
        url: `/v1/ingest${path}`,
        headers: { ...auth, ...headers },
        ...(payload ? { payload } : {}),
      });
    return { ...s, sk, auth, ingest };
  }

  it('is idempotent, lands in moderation and is published by approval', async () => {
    const { ingest, admin, pub, site } = await ingestSetup();
    const body = {
      externalId: 'partner-42',
      translations: [{ locale: 'fr', title: 'Nouvelle agence à Kara', bodyMd: 'Texte' }],
    };
    const first = await ingest('POST', '/articles', body);
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ externalId: 'partner-42', status: 'in_review', visible: false });
    const replay = await ingest('POST', '/articles', body);
    expect(replay.statusCode).toBe(200);
    expect(replay.json().id).toBe(first.json().id);
    expect((await pub('/articles')).json().items).toHaveLength(0);

    const queue = await app.inject({ url: '/v1/admin/articles?status=in_review&source=ingest', headers: admin.get });
    expect(queue.json().items.map((a: { id: string }) => a.id)).toEqual([first.json().id]);
    expect(queue.json().items[0]).toMatchObject({ sourceSiteId: site.id, externalId: 'partner-42' });
    const approve = await app.inject({
      method: 'POST',
      url: `/v1/admin/articles/${first.json().id}/moderate`,
      headers: admin.write,
      payload: { decision: 'approve' },
    });
    expect(approve.json()).toMatchObject({ status: 'published', visible: true });
    expect((await ingest('GET', '/articles/partner-42')).json()).toMatchObject({ status: 'published', visible: true });
    expect((await pub('/articles')).json().items).toHaveLength(1);

    // An edit goes back to review; DELETE archives.
    const edited = await ingest('PUT', '/articles/partner-42', {
      translations: [{ locale: 'fr', title: 'Titre modifié' }],
    });
    expect(edited.json()).toMatchObject({ status: 'in_review', visible: false });
    expect((await ingest('DELETE', '/articles/partner-42')).json().status).toBe('archived');
    expect((await ingest('GET', '/articles/unknown')).statusCode).toBe(404);
  });

  it('accepts an Idempotency-Key header and auto-publishes when the site allows it', async () => {
    const { ingest, pub } = await ingestSetup({ autoPublish: true });
    const res = await ingest(
      'POST',
      '/articles',
      { translations: [{ locale: 'fr', title: 'Direct' }] },
      { 'idempotency-key': 'req-1' },
    );
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ externalId: 'req-1', status: 'published', visible: true });
    expect((await pub('/articles')).json().items).toHaveLength(1);
    expect((await ingest('POST', '/articles', { translations: [{ locale: 'fr', title: 'Sans id' }] })).statusCode).toBe(
      400,
    );
  });

  it('scans uploads, rejects infected files and only accepts covers from the same site', async () => {
    const { ingest, auth, site } = await ingestSetup();
    const upload = (name: string, type: string, body: Buffer, headers: Record<string, string> = auth) => {
      const form = multipart('file', name, type, body);
      return app.inject({
        method: 'POST',
        url: '/v1/ingest/assets',
        headers: { ...headers, 'content-type': form.contentType },
        payload: form.payload,
      });
    };
    const img = await upload('cover.png', 'image/png', await tinyPng());
    expect(img.statusCode).toBe(201);
    expect(img.json().scanStatus).toBe('clean');

    const bad = await upload('cover.png', 'image/png', Buffer.concat([await tinyPng(), Buffer.from(EICAR)]));
    expect(bad.statusCode).toBe(422);
    expect(bad.json().code).toBe('infected_file');
    const audited = await app.ctx.db.select().from(auditLog).where(eq(auditLog.action, 'asset.rejected_infected'));
    expect(audited).toHaveLength(1);
    const pdf = await upload('doc.pdf', 'application/pdf', Buffer.from('%PDF-1.4\n%%EOF'));
    expect(pdf.statusCode).toBe(415);

    const ok = await ingest('POST', '/articles', {
      externalId: 'c1',
      coverAssetId: img.json().id,
      translations: [{ locale: 'fr', title: 'Avec image' }],
    });
    expect(ok.statusCode).toBe(201);

    // Another site's key cannot reuse that image.
    const { site: other } = await createSite(app);
    await addModuleSection(app, other.id, 'articles');
    const { key: otherSk } = await createKey(app, other.id, 'secret', ['articles:write']);
    const foreign = await app.inject({
      method: 'POST',
      url: '/v1/ingest/articles',
      headers: { authorization: `Bearer ${otherSk}` },
      payload: { externalId: 'c1', coverAssetId: img.json().id, translations: [{ locale: 'fr', title: 'Vol' }] },
    });
    expect(foreign.statusCode).toBe(422);
    expect(site.id).not.toBe(other.id);
  });

  it('talks INSTREAM to a clamd server', async () => {
    const server = createServer((sock) => {
      let data = Buffer.alloc(0);
      sock.on('data', (d) => {
        data = Buffer.concat([data, d]);
        if (data.subarray(-4).equals(Buffer.alloc(4))) {
          sock.end(data.includes(Buffer.from('EICAR')) ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
        } else if (data.toString().startsWith('zPING\0')) sock.end('PONG\0');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    const av = new ClamAV('127.0.0.1', port);
    await expect(av.ping()).resolves.toBeUndefined();
    await expect(av.scan(Buffer.alloc(200_000, 1))).resolves.toEqual({ infected: false });
    await expect(av.scan(Buffer.from(EICAR))).resolves.toEqual({ infected: true, signature: 'Eicar-Test-Signature' });
    server.close();
  });
});
