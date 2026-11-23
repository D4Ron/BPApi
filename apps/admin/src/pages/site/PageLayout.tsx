/**
 * The site's "Bons Plans & ZenCard" page, set from here: which blocks show, how many columns, and
 * texts per language. Stored in the promotions module settings; each site applies them in its own
 * design (the API returns options and texts, never markup). Live preview in the site's colours.
 */
import { Pub } from '@kapi/bonplan-contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CreditCard, Lightbulb, Monitor, Smartphone, ZoomIn } from 'lucide-react';
import { type CSSProperties, useState } from 'react';
import { api, type ModuleInfo, type Promotion, type Site } from '../../api.ts';
import { brandOf } from '../../content/preview.tsx';
import { Badge, Button, Card, cx, ErrorBox, Field, Input, Toggle } from '../../ui.tsx';

type PageSettings = Pub.PromotionsPageSettings;
type TextKey = (typeof Pub.PAGE_TEXT_KEYS)[number];

const DEFAULTS: PageSettings = { showCounter: true, showZencardButton: true, showCards: true, columns: 4, texts: {} };

/** What the sites show when a text is left empty (their own text, in French). */
const FALLBACK: Record<TextKey, string> = {
  heroEyebrow: '',
  heroTitle: 'Bons Plans & ZenCard',
  heroText: 'Offres spéciales, promotions et avantages exclusifs sélectionnés pour vous.',
  buttonLabel: 'Recharger ma ZenCard',
  sectionEyebrow: 'Offres & Promotions',
  sectionTitle: 'Nos bons plans du moment',
};
const LABELS: Record<TextKey, [string, number]> = {
  heroEyebrow: ['Sur-titre du bandeau', 60],
  heroTitle: ['Titre du bandeau', 120],
  heroText: ['Texte du bandeau', 300],
  buttonLabel: ['Bouton ZenCard', 60],
  sectionEyebrow: ['Sur-titre de la grille', 60],
  sectionTitle: ['Titre de la grille', 120],
};

export function PageLayoutCard({ site }: { site: Site }) {
  const modules = useQuery({ queryKey: ['modules'], queryFn: () => api<ModuleInfo[]>('GET', '/modules') });
  const state = modules.data?.find((m) => m.key === 'promotions')?.sites.find((s) => s.siteId === site.id);
  if (!modules.data) return null;
  if (!state?.enabled) {
    return (
      <Card title="Page Bons Plans">
        <p className="text-sm text-slate-500">
          Le module Promotions est désactivé pour ce site : activez-le dans Modules pour régler sa page.
        </p>
      </Card>
    );
  }
  const saved = { ...DEFAULTS, ...((state.settings.page as Partial<PageSettings>) ?? {}) };
  return <Editor key={JSON.stringify(saved)} site={site} saved={saved} />;
}

function Editor({ site, saved }: { site: Site; saved: PageSettings }) {
  const qc = useQueryClient();
  const [page, setPage] = useState<PageSettings>(saved);
  const [locale, setLocale] = useState(site.defaultLocale);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const dirty = JSON.stringify(page) !== JSON.stringify(saved);

  const save = useMutation({
    mutationFn: () => api('PUT', `/sites/${site.id}/modules/promotions`, { settings: { page } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['modules'] }),
  });

  const texts = page.texts[locale] ?? {};
  const setText = (k: TextKey, v: string) =>
    setPage({ ...page, texts: { ...page.texts, [locale]: { ...texts, [k]: v || undefined } } });
  const shown = (k: TextKey) => texts[k] || FALLBACK[k] || site.name;

  return (
    <Card
      title="Page Bons Plans"
      subtitle="Ce que la page « Bons Plans & ZenCard » de ce site affiche. Le site garde son design ; ces réglages s'appliquent dans la minute."
      actions={
        <>
          {dirty && <Badge color="amber">Non enregistré</Badge>}
          {save.isSuccess && !dirty && <Badge color="green">Enregistré</Badge>}
          <Button onClick={() => save.mutate()} disabled={save.isPending || !dirty}>
            Enregistrer la mise en page
          </Button>
        </>
      }
    >
      <div className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <div className="space-y-5">
          <fieldset className="space-y-3">
            <legend className="mb-2 text-sm font-semibold text-slate-800">Blocs affichés</legend>
            {(
              [
                ['showZencardButton', 'Bouton « Recharger ma ZenCard »'],
                ['showCounter', 'Compteur « Offres actives »'],
                ['showCards', 'Cartes texte (formations, programmes…)'],
              ] as const
            ).map(([k, label]) => (
              <div key={k} className="flex items-center justify-between gap-3 text-sm text-slate-700">
                {label}
                <Toggle label={label} checked={page[k]} onChange={(v) => setPage({ ...page, [k]: v })} />
              </div>
            ))}
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-slate-800">Affiches par ligne (ordinateur)</legend>
            <div className="flex gap-2">
              {([3, 4] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={page.columns === n}
                  onClick={() => setPage({ ...page, columns: n })}
                  className={cx(
                    'flex-1 rounded-lg border px-3 py-2 text-sm transition',
                    page.columns === n
                      ? 'border-brand-400 bg-brand-50 font-semibold text-brand-800'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50',
                  )}
                >
                  {n} colonnes
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">Toujours 2 colonnes sur tablette et téléphone.</p>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="mb-2 text-sm font-semibold text-slate-800">Textes</legend>
            {site.locales.length > 1 && (
              <div className="flex gap-1">
                {site.locales.map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={l === locale}
                    onClick={() => setLocale(l)}
                    className={cx(
                      'rounded-md px-2.5 py-1 text-xs font-semibold uppercase',
                      l === locale ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                    )}
                  >
                    {l}
                  </button>
                ))}
              </div>
            )}
            <p className="text-xs text-slate-500">
              Laissez vide pour garder le texte du site (traduit dans sa langue).
            </p>
            {Pub.PAGE_TEXT_KEYS.map((k) => (
              <Field key={k} label={LABELS[k][0]}>
                <Input
                  maxLength={LABELS[k][1]}
                  placeholder={locale === 'fr' ? FALLBACK[k] || site.name : 'Texte du site'}
                  value={texts[k] ?? ''}
                  onChange={(e) => setText(k, e.target.value)}
                />
              </Field>
            ))}
          </fieldset>
          <ErrorBox error={save.error} />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-800">Aperçu</p>
            <div className="flex rounded-lg bg-slate-100 p-0.5">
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
                    'rounded-md p-1.5',
                    device === k ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800',
                  )}
                >
                  <Icon className="size-4" aria-hidden />
                  <span className="sr-only">{label}</span>
                </button>
              ))}
            </div>
          </div>
          <PagePreview site={site} page={page} text={shown} mobile={device === 'mobile'} />
        </div>
      </div>
    </Card>
  );
}

function PagePreview({
  site,
  page,
  text,
  mobile,
}: {
  site: Site;
  page: PageSettings;
  text: (k: TextKey) => string;
  mobile: boolean;
}) {
  const brand = brandOf(site);
  const promos = useQuery({
    queryKey: ['promotions', { siteId: site.id, status: 'published', preview: true }],
    queryFn: () => api<{ items: Promotion[] }>('GET', `/promotions?siteId=${site.id}&status=published&limit=12`),
  });
  const items = promos.data?.items ?? [];
  const posters = items.filter((p) => p.kind === 'poster' && p.image?.url);
  const cards = items.filter((p) => p.kind === 'card');
  const title = (p: Promotion) => (p.translations.find((t) => t.locale === 'fr') ?? p.translations[0])?.title ?? '';
  const cols = mobile ? 2 : page.columns;

  return (
    <div className="rounded-2xl bg-slate-100/70 p-3">
      <div
        style={{ '--pv': brand.color, '--pv-accent': brand.accent } as CSSProperties}
        className={cx(
          'mx-auto overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200',
          mobile ? 'max-w-[360px]' : 'max-w-full',
        )}
      >
        <div
          className="px-5 py-8 text-center text-white"
          style={{ background: 'linear-gradient(135deg, color-mix(in srgb, var(--pv) 85%, black), var(--pv))' }}
        >
          {brand.logoUrl && (
            <img src={brand.logoUrl} alt="" className="mx-auto mb-3 h-8 rounded bg-white/90 px-2 py-1" />
          )}
          <p className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: 'var(--pv-accent)' }}>
            {text('heroEyebrow')}
          </p>
          <h3 className={cx('mt-2 font-display font-bold', mobile ? 'text-2xl' : 'text-3xl')}>{text('heroTitle')}</h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-white/80">{text('heroText')}</p>
          {(page.showZencardButton || page.showCounter) && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
              {page.showZencardButton && (
                <span
                  className="inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-bold text-white"
                  style={{ background: 'var(--pv-accent)' }}
                >
                  <CreditCard className="size-4" aria-hidden /> {text('buttonLabel')}
                </span>
              )}
              {page.showCounter && (
                <span className="flex items-center gap-5">
                  <span>
                    <b className="block text-2xl">{posters.length + (page.showCards ? cards.length : 0)}</b>
                    <span className="text-[10px] uppercase tracking-wider text-white/70">Offres actives</span>
                  </span>
                  <span className="h-8 w-px bg-white/25" />
                  <span>
                    <b className="block text-2xl" style={{ color: 'var(--pv-accent)' }}>
                      ZenCard
                    </b>
                    <span className="text-[10px] uppercase tracking-wider text-white/70">Votre carte avantages</span>
                  </span>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="bg-slate-50 px-4 py-6">
          <p className="text-center text-[11px] font-bold uppercase tracking-[0.18em]" style={{ color: 'var(--pv)' }}>
            {text('sectionEyebrow')}
          </p>
          <h4 className="mt-1 text-center font-display text-xl font-bold text-slate-900">{text('sectionTitle')}</h4>
          <div className="mt-4 grid gap-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {(posters.length ? posters : Array.from({ length: cols })).slice(0, cols * 2).map((p, i) => {
              const promo = p as Promotion | undefined;
              return (
                <div key={promo?.id ?? i} className="overflow-hidden rounded-md bg-white shadow-sm">
                  <div className="relative aspect-[3/4] bg-slate-200">
                    {promo?.image?.url && <img src={promo.image.url} alt="" className="h-full w-full object-cover" />}
                    <span
                      className="absolute left-1.5 top-1.5 rounded-full px-1.5 py-px text-[9px] font-bold text-white"
                      style={{ background: 'var(--pv-accent)' }}
                    >
                      ZenCard
                    </span>
                    <ZoomIn className="absolute bottom-1.5 right-1.5 size-3.5 text-white drop-shadow" aria-hidden />
                  </div>
                  <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                    <span className="truncate text-[10px] font-semibold text-slate-800">
                      {promo ? title(promo) : 'Affiche'}
                    </span>
                    <ArrowRight className="size-3 shrink-0" style={{ color: 'var(--pv)' }} aria-hidden />
                  </div>
                </div>
              );
            })}
          </div>
          {page.showCards && cards.length > 0 && (
            <div className={cx('mt-3 grid gap-2.5', !mobile && 'grid-cols-2')}>
              {cards.slice(0, 2).map((c) => (
                <div
                  key={c.id}
                  className="rounded-md bg-white p-3 shadow-sm"
                  style={{ borderTop: '3px solid var(--pv-accent)' }}
                >
                  <Lightbulb className="size-4" style={{ color: 'var(--pv-accent)' }} aria-hidden />
                  <p className="mt-1 text-xs font-bold text-slate-900">{title(c)}</p>
                </div>
              ))}
            </div>
          )}
          {posters.length > cols * 2 && (
            <p className="mt-3 text-center text-xs text-slate-400">… et {posters.length - cols * 2} autres affiches</p>
          )}
        </div>
      </div>
    </div>
  );
}
