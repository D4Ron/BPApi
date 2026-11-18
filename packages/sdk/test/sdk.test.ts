import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bonPlanTags, createBonPlanClient, mergeSections, withFallback } from '../src/index.js';
import { verifyBonPlanSignature } from '../src/webhooks.js';

const sign = (secret: string, t: number, body: string) =>
  `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

describe('verifyBonPlanSignature', () => {
  const body = '{"event":"content.published"}';
  it('accepts a fresh valid signature', async () => {
    expect(await verifyBonPlanSignature({ secret: 's', header: sign('s', 1000, body), rawBody: body, now: 1100 })).toBe(
      true,
    );
  });
  it('rejects tampering, wrong secrets, stale and malformed headers', async () => {
    const h = sign('s', 1000, body);
    expect(await verifyBonPlanSignature({ secret: 's', header: h, rawBody: `${body} `, now: 1000 })).toBe(false);
    expect(await verifyBonPlanSignature({ secret: 'x', header: h, rawBody: body, now: 1000 })).toBe(false);
    expect(await verifyBonPlanSignature({ secret: 's', header: h, rawBody: body, now: 1301 })).toBe(false);
    expect(await verifyBonPlanSignature({ secret: 's', header: 'garbage', rawBody: body })).toBe(false);
    expect(await verifyBonPlanSignature({ secret: 's', header: null, rawBody: body })).toBe(false);
  });
});

describe('client', () => {
  it('sends the key, passes Next tags and raises typed errors', async () => {
    const calls: { url: string; key: string | null; next?: unknown }[] = [];
    const fake = async (req: Request, init?: RequestInit & { next?: unknown }) => {
      calls.push({ url: req.url, key: req.headers.get('x-bonplan-key'), next: init?.next });
      if (req.url.includes('/promotions')) return Response.json({ locale: 'fr', items: [], nextCursor: null });
      return new Response(JSON.stringify({ code: 'invalid_key', detail: 'nope', status: 401 }), {
        status: 401,
        headers: { 'content-type': 'application/problem+json' },
      });
    };
    const c = createBonPlanClient({
      baseUrl: 'https://api.test/',
      site: 'diwa',
      key: 'pk_x',
      locale: 'pt',
      fetch: fake,
      next: { revalidate: 60 },
    });
    await c.listPromotions({ section: 'zencard' });
    expect(calls[0]!.url).toBe('https://api.test/v1/sites/diwa/promotions?section=zencard&locale=pt');
    expect(calls[0]!.key).toBe('pk_x');
    expect(calls[0]!.next).toEqual({ revalidate: 60, tags: ['bonplan:diwa', 'bonplan:diwa:promotions'] });
    await expect(c.getSite()).rejects.toMatchObject({ name: 'BonPlanError', status: 401, code: 'invalid_key' });
    expect(await withFallback(() => c.getSite(), null)).toBeNull();
  });
});

describe('articles and tenders', () => {
  it('builds detail URLs and tags per type', async () => {
    const calls: { url: string; next?: { tags: string[] } }[] = [];
    const fake = async (req: Request, init?: RequestInit & { next?: { tags: string[] } }) => {
      calls.push({ url: req.url, next: init?.next });
      return Response.json({});
    };
    const c = createBonPlanClient({ baseUrl: 'https://api.test', site: 'bonici', key: 'pk', fetch: fake, next: {} });
    await c.getTender('AO/2026 01');
    await c.listTenders({ phase: 'open' });
    await c.getArticle('fete-de-fin-d-annee', { locale: 'en' });
    expect(calls.map((x) => x.url)).toEqual([
      'https://api.test/v1/sites/bonici/tenders/AO%2F2026%2001',
      'https://api.test/v1/sites/bonici/tenders?phase=open',
      'https://api.test/v1/sites/bonici/articles/fete-de-fin-d-annee?locale=en',
    ]);
    expect(calls[0]!.next?.tags).toEqual(['bonplan:bonici', 'bonplan:bonici:tenders']);
    expect(calls[2]!.next?.tags).toEqual(['bonplan:bonici', 'bonplan:bonici:articles']);
  });
});

describe('helpers', () => {
  it('builds tags and merges local sections', () => {
    expect(bonPlanTags('zener', 'promotion', 'id1')).toEqual([
      'bonplan:zener',
      'bonplan:zener:promotions',
      'bonplan:zener:promotion:id1',
    ]);
    const api = [
      {
        slug: 'bons-plans',
        type: 'promotions' as const,
        title: 'Bons plans',
        position: 0,
        href: '/bon-plan/bons-plans',
        external: false,
      },
      {
        slug: 'actualites',
        type: 'articles' as const,
        title: 'Actualités',
        position: 10,
        href: '/bon-plan/actualites',
        external: false,
      },
    ];
    const merged = mergeSections(api, [
      { slug: 'carriere', title: 'Carrière', href: '/carriere', position: 5 },
      { slug: 'contact', title: 'Contact', href: '/contact' },
      { slug: 'bons-plans', title: 'doublon', href: '/x' },
    ]);
    expect(merged.map((s) => s.slug)).toEqual(['bons-plans', 'carriere', 'actualites', 'contact']);
  });
});
