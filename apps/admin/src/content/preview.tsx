/**
 * Live preview for the content editors: how an item will look on a site, as a thumbnail (card in the
 * list) and in full (enlarged poster, detail or article), in the colours of the chosen site. The
 * Markdown is rendered by the API itself, so the preview matches what the sites receive.
 */
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bold,
  CalendarDays,
  CreditCard,
  Gift,
  GraduationCap,
  Heading2,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListOrdered,
  type LucideIcon,
  Monitor,
  Percent,
  Quote,
  Smartphone,
  Sparkles,
  Star,
  Tag,
  Ticket,
  UserPlus,
  ZoomIn,
} from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { api, type Site } from '../api.ts';
import { cx, Field, Textarea } from '../ui.tsx';

/* ---------- site and device ---------- */

export type Brand = { name: string; color: string; accent: string; logoUrl: string | null };

const DEFAULT_BRAND: Brand = { name: 'Aperçu', color: '#036eb1', accent: '#d4a94a', logoUrl: null };
export const brandOf = (s: Site | undefined): Brand =>
  s
    ? {
        name: s.name,
        color: s.branding.color ?? DEFAULT_BRAND.color,
        accent: s.branding.accent ?? DEFAULT_BRAND.accent,
        logoUrl: s.branding.logoUrl,
      }
    : DEFAULT_BRAND;

const brandStyle = (b: Brand) => ({ '--pv': b.color, '--pv-accent': b.accent }) as CSSProperties;

/** The sites the item is placed on first (in that order), then the others. */
export function usePreviewSites(placedSiteIds: string[]) {
  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  const all = sites.data ?? [];
  const placed = placedSiteIds.map((id) => all.find((s) => s.id === id)).filter((s): s is Site => !!s);
  return [...new Set([...placed, ...all])];
}

export type PreviewTab = { key: string; label: string; render: (brand: Brand) => ReactNode };

export function PreviewPanel({ siteIds, tabs, note }: { siteIds: string[]; tabs: PreviewTab[]; note?: string }) {
  const sites = usePreviewSites(siteIds);
  const [siteId, setSiteId] = useState<string | null>(null);
  const [tab, setTab] = useState(tabs[0]!.key);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const site = sites.find((s) => s.id === siteId) ?? sites[0];
  const brand = brandOf(site);
  const current = tabs.find((t) => t.key === tab) ?? tabs[0]!;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="space-y-3 border-b border-slate-100 p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-slate-900">Aperçu</h2>
          <fieldset className="flex rounded-lg bg-slate-100 p-0.5">
            <legend className="sr-only">Taille d'écran</legend>
            {(
              [
                ['desktop', Monitor, 'Ordinateur'],
                ['mobile', Smartphone, 'Mobile'],
              ] as const
            ).map(([k, Icon, label]) => (
              <button
                key={k}
                type="button"
                title={label}
                aria-pressed={device === k}
                onClick={() => setDevice(k)}
                className={cx(
                  'rounded-md p-1.5 transition-colors',
                  device === k ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800',
                )}
              >
                <Icon className="size-4" aria-hidden />
                <span className="sr-only">{label}</span>
              </button>
            ))}
          </fieldset>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-500">
          Sur le site
          <select
            className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-sm text-slate-800"
            value={site?.id ?? ''}
            onChange={(e) => setSiteId(e.target.value)}
          >
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-1" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={t.key === current.key}
              onClick={() => setTab(t.key)}
              className={cx(
                'flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                t.key === current.key ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>
      <div className="bg-slate-100/70 p-4">
        <div
          style={brandStyle(brand)}
          className={cx(
            'mx-auto overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200 transition-all',
            device === 'mobile' ? 'max-w-[340px]' : 'max-w-full',
          )}
        >
          <SiteBar brand={brand} />
          <div className="p-4">{current.render(brand)}</div>
        </div>
      </div>
      {note && <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">{note}</p>}
    </section>
  );
}

function SiteBar({ brand }: { brand: Brand }) {
  return (
    <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2">
      {brand.logoUrl ? (
        <img src={brand.logoUrl} alt="" className="h-6 max-w-24 object-contain" />
      ) : (
        <span className="size-5 rounded" style={{ background: brand.color }} />
      )}
      <span className="truncate text-xs font-semibold text-slate-500">{brand.name}</span>
      <span className="ml-auto flex gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="h-1.5 w-6 rounded-full bg-slate-200" />
        ))}
      </span>
    </div>
  );
}

const Placeholder = ({ label, className }: { label: string; className?: string }) => (
  <div
    className={cx(
      'flex items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-xs font-medium text-slate-400',
      className,
    )}
  >
    {label}
  </div>
);

/* ---------- promotions ---------- */

export function PosterThumb({ title, imageUrl, badge }: { title: string; imageUrl: string | null; badge: string }) {
  return (
    <div className="mx-auto max-w-[220px] overflow-hidden rounded-lg bg-white shadow-md ring-1 ring-slate-100">
      <div className="relative aspect-[3/4] overflow-hidden">
        {imageUrl ? (
          <img src={imageUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <Placeholder label="Affiche (portrait 3:4)" className="h-full" />
        )}
        <span
          className="absolute left-2.5 top-2.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
          style={{ background: 'var(--pv-accent)' }}
        >
          {badge}
        </span>
        <span className="absolute bottom-2.5 right-2.5 flex size-8 items-center justify-center rounded-full bg-white/90 text-slate-700">
          <ZoomIn className="size-4" aria-hidden />
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
        <b className="text-[13px] leading-snug text-slate-900">{title || 'Titre de l’affiche'}</b>
        <ArrowRight className="size-4 shrink-0" style={{ color: 'var(--pv)' }} aria-hidden />
      </div>
    </div>
  );
}

export function PosterViewer({ title, imageUrl }: { title: string; imageUrl: string | null }) {
  return (
    <div className="rounded-lg bg-slate-900/95 p-4 text-center">
      {imageUrl ? (
        <img src={imageUrl} alt="" className="mx-auto max-h-96 rounded-md" />
      ) : (
        <Placeholder label="Affiche" className="mx-auto aspect-[3/4] max-h-96 rounded-md" />
      )}
      <p className="mt-3 text-sm font-semibold text-white">
        {title || 'Titre de l’affiche'}
        <small className="block text-xs font-normal text-white/60">1 / 8 — flèches ‹ › pour naviguer</small>
      </p>
    </div>
  );
}

export const CARD_ICONS: [string, LucideIcon, string][] = [
  ['lightbulb', Lightbulb, 'Idée'],
  ['gift', Gift, 'Cadeau'],
  ['users-plus', UserPlus, 'Parrainage'],
  ['tag', Tag, 'Promo'],
  ['percent', Percent, 'Réduction'],
  ['graduation-cap', GraduationCap, 'Formation'],
  ['credit-card', CreditCard, 'Carte'],
  ['ticket', Ticket, 'Ticket'],
  ['star', Star, 'Étoile'],
  ['sparkles', Sparkles, 'Nouveau'],
];
export const iconFor = (name: string | null | undefined) => CARD_ICONS.find(([k]) => k === name)?.[1] ?? Lightbulb;

export function OfferCardThumb({
  title,
  text,
  badge,
  icon,
  imageUrl,
  linkLabel,
  hasLink,
}: {
  title: string;
  text: string;
  badge: string;
  icon: string;
  imageUrl: string | null;
  linkLabel: string;
  hasLink: boolean;
}) {
  const Icon = iconFor(icon);
  return (
    <div
      className="overflow-hidden rounded-lg bg-white shadow-md ring-1 ring-slate-100"
      style={{ borderTop: '3px solid var(--pv-accent)' }}
    >
      {imageUrl && <img src={imageUrl} alt="" className="aspect-[16/9] w-full object-cover" />}
      <div className="p-5">
        <span
          className="mb-3 flex size-11 items-center justify-center rounded-lg"
          style={{ background: 'color-mix(in srgb, var(--pv-accent) 18%, white)', color: 'var(--pv-accent)' }}
        >
          <Icon className="size-5" aria-hidden />
        </span>
        {badge && (
          <span
            className="rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
            style={{ background: 'var(--pv-accent)' }}
          >
            {badge}
          </span>
        )}
        <h3 className="mt-2 font-display text-base font-bold leading-snug text-slate-900">
          {title || 'Titre de la carte'}
        </h3>
        <p className="mt-1.5 line-clamp-3 text-sm text-slate-600">{text || 'L’accroche apparaît ici.'}</p>
        {hasLink && (
          <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold" style={{ color: 'var(--pv)' }}>
            {linkLabel || 'Voir le détail'} <ArrowRight className="size-3.5" aria-hidden />
          </span>
        )}
      </div>
    </div>
  );
}

/* ---------- articles ---------- */

const dateFr = (iso: string | null) =>
  new Date(iso ?? Date.now()).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

export function ArticleThumb({
  title,
  excerpt,
  coverUrl,
  date,
}: {
  title: string;
  excerpt: string;
  coverUrl: string | null;
  date: string | null;
}) {
  return (
    <div className="mx-auto max-w-[300px] overflow-hidden rounded-lg bg-white shadow-md ring-1 ring-slate-100">
      {coverUrl ? (
        <img src={coverUrl} alt="" className="aspect-[16/10] w-full object-cover" />
      ) : (
        <Placeholder label="Image de couverture" className="aspect-[16/10]" />
      )}
      <div className="p-4">
        <p className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--pv)' }}>
          <CalendarDays className="size-3.5" aria-hidden /> {dateFr(date)}
        </p>
        <h3 className="mt-1.5 font-display text-base font-bold leading-snug text-slate-900">
          {title || 'Titre de l’article'}
        </h3>
        <p className="mt-1.5 line-clamp-3 text-sm text-slate-600">{excerpt || 'Le chapeau apparaît ici.'}</p>
        <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold" style={{ color: 'var(--pv)' }}>
          Lire l’article <ArrowRight className="size-3.5" aria-hidden />
        </span>
      </div>
    </div>
  );
}

/** The full view: an article, or a promotion's detail. `html` comes from the API's Markdown renderer. */
export function FullView({
  title,
  lead,
  imageUrl,
  meta,
  html,
  loading,
  cta,
  imagePlaceholder = true,
}: {
  /** Show an empty image frame when there is no image (articles); off for text cards. */
  imagePlaceholder?: boolean;
  title: string;
  lead: string;
  imageUrl: string | null;
  meta?: string;
  html: string;
  loading?: boolean;
  cta?: { label: string; url: string } | null;
}) {
  return (
    <article>
      {imageUrl ? (
        <img src={imageUrl} alt="" className="aspect-[16/8] w-full rounded-lg object-cover" />
      ) : imagePlaceholder ? (
        <Placeholder label="Image" className="aspect-[16/8] rounded-lg" />
      ) : null}
      {meta && (
        <p className="mt-4 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--pv)' }}>
          {meta}
        </p>
      )}
      <h1 className="mt-1.5 font-display text-2xl font-bold leading-tight text-slate-900">{title || 'Titre'}</h1>
      {lead && <p className="mt-3 text-base font-medium leading-relaxed text-slate-700">{lead}</p>}
      <div className={cx('pv-prose mt-4', loading && 'opacity-60')}>
        {html ? (
          // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitised by the API (same renderer as the public API)
          <div dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <p className="text-slate-400">Le texte apparaît ici.</p>
        )}
      </div>
      {cta && (
        <span
          className="mt-5 inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-bold text-white"
          style={{ background: 'var(--pv)' }}
        >
          {cta.label || 'En savoir plus'} <ArrowRight className="size-4" aria-hidden />
        </span>
      )}
    </article>
  );
}

/* ---------- editing helpers ---------- */

/** Markdown → sanitised HTML through the API, debounced while typing. */
export function useMarkdownHtml(markdown: string) {
  const [debounced, setDebounced] = useState(markdown);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(markdown), 350);
    return () => clearTimeout(t);
  }, [markdown]);
  const q = useQuery({
    queryKey: ['md-preview', debounced],
    queryFn: () => api<{ html: string }>('POST', '/preview/markdown', { markdown: debounced }),
    enabled: debounced.trim().length > 0,
    placeholderData: (prev) => prev,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return { html: debounced.trim() ? (q.data?.html ?? '') : '', loading: q.isFetching || debounced !== markdown };
}

const TOOLS: [LucideIcon, string, (sel: string) => [string, string, string]][] = [
  [Bold, 'Gras', (s) => ['**', s || 'texte en gras', '**']],
  [Italic, 'Italique', (s) => ['*', s || 'texte en italique', '*']],
  [Heading2, 'Intertitre', (s) => ['\n## ', s || 'Intertitre', '\n']],
  [List, 'Liste à puces', (s) => ['\n- ', s || 'élément', '\n']],
  [ListOrdered, 'Liste numérotée', (s) => ['\n1. ', s || 'élément', '\n']],
  [Quote, 'Citation', (s) => ['\n> ', s || 'citation', '\n']],
  [Link2, 'Lien', (s) => ['[', s || 'texte du lien', '](https://)']],
];

/** Textarea with a formatting toolbar, so nobody has to remember Markdown. */
export function MarkdownField({
  label,
  hint,
  value,
  onChange,
  rows = 10,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const apply = (make: (sel: string) => [string, string, string]) => {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const [before, middle, after] = make(value.slice(a, b));
    onChange(value.slice(0, a) + before + middle + after + value.slice(b));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + before.length, a + before.length + middle.length);
    });
  };
  return (
    <Field label={label} hint={hint}>
      <div className="overflow-hidden rounded-lg border border-slate-200 focus-within:border-brand-400 focus-within:ring-2 focus-within:ring-brand-100">
        <div className="flex flex-wrap gap-0.5 border-b border-slate-100 bg-slate-50 px-1.5 py-1">
          {TOOLS.map(([Icon, title, make]) => (
            <button
              key={title}
              type="button"
              title={title}
              onClick={() => apply(make)}
              className="rounded p-1.5 text-slate-500 transition-colors hover:bg-white hover:text-slate-900"
            >
              <Icon className="size-4" aria-hidden />
              <span className="sr-only">{title}</span>
            </button>
          ))}
        </div>
        <Textarea
          ref={ref}
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="rounded-none border-0 shadow-none focus:ring-0"
        />
      </div>
    </Field>
  );
}

/** `12 / 120` under a field, amber near the limit. */
export function CharCount({ value, max }: { value: string; max: number }) {
  const n = value.length;
  return (
    <span
      className={cx(
        'text-xs tabular-nums',
        n > max ? 'text-red-600' : n > max * 0.9 ? 'text-amber-600' : 'text-slate-400',
      )}
    >
      {n} / {max}
    </span>
  );
}
