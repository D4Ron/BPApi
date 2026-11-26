/**
 * Demo mode (`VITE_DEMO=true`): the admin runs without a backend, on a snapshot of real data
 * (src/demo/snapshot.json, made by apps/api/src/scripts/demo-snapshot.ts). Reads are served from
 * the snapshot with the API's own filters; writes are refused with a clear message.
 */
import type { Me } from '../api.ts';
import snapshot from './snapshot.json';

const files = import.meta.glob('./assets/*', { eager: true, query: '?url', import: 'default' }) as Record<
  string,
  string
>;

/** Points `demo-asset:<file>` URLs at the bundled files. */
function resolveAssets<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value).replace(/"demo-asset:([^"]+)"/g, (_m, f: string) =>
      JSON.stringify(files[`./assets/${f}`] ?? ''),
    ),
  ) as T;
}
const data = resolveAssets(snapshot);

type Row = { id: string; status?: string; source?: string };
type Placed = Row & { placements: { siteId: string }[]; translations: { title: string }[] };

export const DEMO_ME: Me = {
  id: '00000000-0000-7000-8000-000000000001',
  email: 'demo@oseor.tg',
  name: 'Démo',
  role: 'super_admin',
  siteIds: [],
  totpEnabled: true,
  totpRequired: false,
  totpSetupRequired: false,
  csrfToken: 'demo',
};

export const DEMO_TAKEN_AT = data.takenAt;

/** Demo sign-in survives a reload (this tab only). */
const KEY = 'bonplan-demo-signed-in';
const isSignedIn = () => {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};
const setSignedIn = (v: boolean) => {
  try {
    if (v) sessionStorage.setItem(KEY, '1');
    else sessionStorage.removeItem(KEY);
  } catch {
    // storage blocked: sign-in lasts until reload
  }
};

class DemoError extends Error {
  readonly status: number;
  readonly problem: { detail: string; code: string };
  constructor(status: number, detail: string, code = 'demo') {
    super(detail);
    this.status = status;
    this.problem = { detail, code };
  }
}

function list(items: Placed[], q: URLSearchParams) {
  let out = items;
  const siteId = q.get('siteId');
  if (siteId) out = out.filter((x) => x.placements.some((p) => p.siteId === siteId));
  for (const key of ['status', 'source'] as const) {
    const v = q.get(key);
    if (v) out = out.filter((x) => x[key] === v);
  }
  const text = q.get('q')?.toLowerCase();
  if (text) out = out.filter((x) => x.translations.some((t) => t.title.toLowerCase().includes(text)));
  const limit = Number(q.get('limit') ?? 50);
  return { items: out.slice(0, limit), total: out.length };
}

const byId = <T extends { id: string }>(rows: T[], id: string | undefined) => {
  const row = rows.find((r) => r.id === id);
  if (!row) throw new DemoError(404, 'Ressource introuvable.', 'not_found');
  return row;
};

/** Minimal Markdown for the demo preview: escaped text, headings, bold/italic, lists, paragraphs. */
function demoMarkdown(md: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s: string) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>');
  return md
    .split(/\n{2,}/)
    .map((block) => {
      const b = block.trim();
      if (!b) return '';
      const h = b.match(/^(#{2,3})\s+(.*)$/);
      if (h) return `<h${h[1]!.length}>${inline(h[2]!)}</h${h[1]!.length}>`;
      if (/^[-*]\s/.test(b)) {
        const items = b.split(/\n/).map((l) => `<li>${inline(l.replace(/^[-*]\s+/, ''))}</li>`);
        return `<ul>${items.join('')}</ul>`;
      }
      return `<p>${inline(b).replace(/\n/g, '<br>')}</p>`;
    })
    .join('');
}

/** Simulated DeepL credit used, so the demo's credit counter moves. */
let demoChars = 41_250;

export async function demoApi<T>(method: string, fullPath: string, body?: unknown): Promise<T> {
  await new Promise((r) => setTimeout(r, 120)); // feel like a network call
  const [path = '', query = ''] = fullPath.split('?');
  const q = new URLSearchParams(query);
  const seg = path.split('/').filter(Boolean);

  if (path === '/auth/login' && method === 'POST') {
    setSignedIn(true);
    return DEMO_ME as T;
  }
  if (path === '/auth/logout' && method === 'POST') {
    setSignedIn(false);
    return { ok: true } as T;
  }
  if (path === '/auth/me') {
    if (!isSignedIn()) throw new DemoError(401, 'Connexion requise.', 'unauthenticated');
    return DEMO_ME as T;
  }
  if (path === '/preview/markdown' && method === 'POST') {
    // No API in the demo: a plain-text approximation, so the editors' preview still shows the text.
    const md = String((body as { markdown?: string } | undefined)?.markdown ?? '');
    return { html: demoMarkdown(md) } as T;
  }
  if (path === '/translate/status') {
    return { available: true, languages: ['fr', 'en', 'pt'], usage: { used: demoChars, limit: 1_000_000 } } as T;
  }
  if (path === '/translate' && method === 'POST') {
    // Simulated: the real admin calls DeepL through the API.
    const { texts = [], target = 'en' } = (body ?? {}) as { texts?: string[]; target?: string };
    demoChars += texts.reduce((n, t) => n + t.length, 0);
    return { texts: texts.map((t) => (t.trim() ? `[${target.toUpperCase()}] ${t}` : t)) } as T;
  }
  if (method !== 'GET') {
    throw new DemoError(403, 'Démo : les modifications ne sont pas enregistrées.');
  }

  const promotions = data.promotions as unknown as Placed[];
  const articles = data.articles as unknown as Placed[];
  const sections = data.sections as Record<string, unknown[]>;

  switch (seg[0]) {
    case 'sites':
      if (!seg[1]) return data.sites as T;
      if (seg[2] === 'sections') return (sections[seg[1]] ?? []) as T;
      if (seg[2] === 'keys') return [] as T;
      return byId(data.sites, seg[1]) as T;
    case 'modules':
      return data.modules as T;
    case 'promotions':
      return (seg[1] ? byId(promotions, seg[1]) : list(promotions, q)) as T;
    case 'articles':
      return (seg[1] ? byId(articles, seg[1]) : list(articles, q)) as T;
    case 'users':
      return data.users as T;
    case 'audit': {
      const action = q.get('action');
      const items = (data.audit as { action: string }[]).filter((a) => !action || a.action === action);
      return { items: items.slice(0, Number(q.get('limit') ?? 50)), nextBefore: null } as T;
    }
    default:
      throw new DemoError(404, 'Indisponible en démo.', 'not_found');
  }
}

export { DemoError };
