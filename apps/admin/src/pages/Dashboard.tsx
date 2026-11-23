/**
 * Landing page: which sites read the API right now, and what their Bon Plan section shows.
 * The preview is built from live content only (published, inside its window, placed on the site).
 */
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight, ExternalLink, Globe, Megaphone, Newspaper, Plug, ShieldCheck } from 'lucide-react';
import { type CSSProperties, useState } from 'react';
import { type Article, api, formatDate, type Promotion, type Section, type Site } from '../api.ts';
import { Badge, Card, cx, EmptyState, Loading, PageTitle } from '../ui.tsx';

type Live = { promotions: Promotion[]; articles: Article[] };
type Placed = { placements: { sectionId: string; pinned: boolean; position: number }[] };

const DAY = 86_400_000;
const ago = (iso: string) => {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  return `le ${formatDate(iso)}`;
};

function connectionStatus(s: Site) {
  const { activeKeys, lastApiCallAt } = s.connection;
  if (lastApiCallAt && Date.now() - new Date(lastApiCallAt).getTime() < DAY) {
    return { color: 'green' as const, label: 'Connecté', detail: `Dernier appel ${ago(lastApiCallAt)}` };
  }
  if (lastApiCallAt)
    return { color: 'amber' as const, label: 'Inactif', detail: `Dernier appel ${ago(lastApiCallAt)}` };
  if (activeKeys > 0) return { color: 'amber' as const, label: 'Clé créée', detail: "Aucun appel pour l'instant" };
  return { color: 'slate' as const, label: 'Pas encore connecté', detail: 'Aucune clé publique' };
}

/** Same order as the public API: pinned first, then by position. */
const byPlacement = (sectionId: string) => (a: Placed, b: Placed) => {
  const pa = a.placements.find((p) => p.sectionId === sectionId)!;
  const pb = b.placements.find((p) => p.sectionId === sectionId)!;
  return Number(pb.pinned) - Number(pa.pinned) || pa.position - pb.position;
};
const inSection = <T extends Placed>(items: T[], sectionId: string) =>
  items.filter((x) => x.placements.some((p) => p.sectionId === sectionId)).sort(byPlacement(sectionId));
const fr = <T extends { locale: string }>(trs: T[]) => trs.find((t) => t.locale === 'fr') ?? trs[0];
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export function DashboardPage() {
  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  const promos = useQuery({
    queryKey: ['promotions', 'live'],
    queryFn: () => api<{ items: Promotion[] }>('GET', '/promotions?status=published&limit=200'),
  });
  const articles = useQuery({
    queryKey: ['articles', 'live'],
    queryFn: () => api<{ items: Article[] }>('GET', '/articles?status=published&limit=200'),
  });
  const review = useQuery({
    queryKey: ['articles', 'review-count'],
    queryFn: () => api<{ total: number }>('GET', '/articles?status=in_review&limit=1'),
  });
  const sectionQs = useQueries({
    queries: (sites.data ?? []).map((s) => ({
      queryKey: ['sections', s.id],
      queryFn: () => api<Section[]>('GET', `/sites/${s.id}/sections`),
    })),
  });
  const [picked, setPicked] = useState<string | null>(null);

  const live: Live = {
    promotions: (promos.data?.items ?? []).filter((p) => p.visible),
    articles: (articles.data?.items ?? []).filter((a) => a.visible),
  };
  const onSite = (siteId: string) => {
    const placed = (x: { placements: { siteId: string }[] }) => x.placements.some((p) => p.siteId === siteId);
    return {
      promotions: live.promotions.filter(placed).length,
      articles: live.articles.filter(placed).length,
    };
  };

  const siteList = sites.data ?? [];
  const connected = siteList.filter((s) => connectionStatus(s).color === 'green').length;
  const current =
    siteList.find((s) => s.id === picked) ??
    siteList.find((s) => connectionStatus(s).color === 'green') ??
    siteList.find((s) => Object.values(onSite(s.id)).some((n) => n > 0)) ??
    siteList[0];
  const currentSections = (sectionQs.flatMap((q) => q.data ?? []) ?? []).filter(
    (s) => s.siteId === current?.id && s.visible,
  );

  return (
    <>
      <PageTitle subtitle="La section « Bon Plan » de chaque site du groupe vient de cette API. Voici ce qui est en ligne en ce moment.">
        Bon Plan
      </PageTitle>

      {(review.data?.total ?? 0) > 0 && (
        <Link
          to="/moderation"
          className="mb-6 flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 transition hover:bg-amber-100 animate-fade-up"
        >
          <ShieldCheck className="size-5 shrink-0" />
          <span className="flex-1">
            {plural(review.data?.total ?? 0, 'article attend', 'articles attendent')} une relecture avant d’être publié.
          </span>
          <span className="inline-flex items-center gap-1 font-semibold">
            Relire <ArrowRight className="size-4" />
          </span>
        </Link>
      )}

      <Card
        title="Sites connectés"
        subtitle={
          sites.data
            ? `${connected} sur ${siteList.length} lisent l’API aujourd’hui. Un site est connecté quand il appelle l’API avec sa clé publique.`
            : undefined
        }
        className="animate-fade-up"
      >
        {sites.isPending ? (
          <Loading />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 stagger">
            {siteList.map((s) => {
              const st = connectionStatus(s);
              const n = onSite(s.id);
              const active = current?.id === s.id;
              const brand = {
                '--site': s.branding.color ?? '#036eb1',
                '--site-accent': s.branding.accent ?? s.branding.color ?? '#0b2a4a',
              } as CSSProperties;
              // The site's own colours and logo appear only on hover and while selected
              // (classes written out in full so Tailwind generates them).
              return (
                <button
                  key={s.id}
                  type="button"
                  style={brand}
                  data-active={active}
                  onClick={() => {
                    setPicked(s.id);
                    requestAnimationFrame(() =>
                      document.getElementById('apercu')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                    );
                  }}
                  aria-pressed={active}
                  className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 pt-5 text-left transition duration-300 hover:-translate-y-0.5 hover:border-[var(--site)] hover:bg-[color-mix(in_srgb,var(--site)_5%,white)] hover:shadow-[0_14px_32px_-16px_var(--site)] data-[active=true]:border-[var(--site)] data-[active=true]:bg-[color-mix(in_srgb,var(--site)_7%,white)] data-[active=true]:shadow-[0_14px_32px_-16px_var(--site)] data-[active=true]:ring-2 data-[active=true]:ring-[color-mix(in_srgb,var(--site)_22%,transparent)]"
                >
                  <span
                    aria-hidden
                    className={cx(
                      'absolute inset-x-0 top-0 h-1 origin-left scale-x-0 bg-[linear-gradient(90deg,var(--site),var(--site-accent))] transition-transform duration-500',
                      'group-hover:scale-x-100 group-data-[active=true]:scale-x-100',
                    )}
                  />
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p
                        className={cx(
                          'font-display font-bold text-slate-900 transition-colors',
                          'group-hover:text-[var(--site)] group-data-[active=true]:text-[var(--site)]',
                        )}
                      >
                        {s.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        <code>{s.routeBase}</code> · {s.locales.join(', ')}
                      </p>
                    </div>
                    {s.branding.logoUrl && (
                      <img
                        src={s.branding.logoUrl}
                        alt={s.name}
                        className={cx(
                          'h-9 max-w-28 shrink-0 -translate-y-1 object-contain opacity-0 transition duration-300',
                          'group-hover:translate-y-0 group-hover:opacity-100 group-data-[active=true]:translate-y-0 group-data-[active=true]:opacity-100',
                        )}
                      />
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Badge color={st.color} dot>
                      {st.label}
                    </Badge>
                    <span className="text-xs text-slate-500">{st.detail}</span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                    {(
                      [
                        [Megaphone, plural(n.promotions, 'promotion', 'promotions')],
                        [Newspaper, plural(n.articles, 'actualité', 'actualités')],
                      ] as const
                    ).map(([Icon, label]) => (
                      <span key={label} className="inline-flex items-center gap-1">
                        <Icon
                          className={cx(
                            'size-3.5 text-slate-400 transition-colors',
                            'group-hover:text-[var(--site)] group-data-[active=true]:text-[var(--site)]',
                          )}
                        />
                        {label}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        )}
        {sites.data && connected === 0 && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-surface p-3 text-sm text-slate-600">
            <Plug className="mt-0.5 size-4 shrink-0 text-slate-400" />
            Aucun site ne lit encore l’API : ils affichent toujours leurs propres données. Le contenu ci-dessous est
            prêt et apparaîtra dès qu’un site sera branché avec sa clé publique (Sites & sections → Clés API).
          </p>
        )}
      </Card>

      {current && (
        <div id="apercu" className="scroll-mt-20">
          <Card
            className="mt-6 animate-fade-up [animation-delay:100ms]"
            title={
              <span className="flex items-center gap-3">
                {current.branding.logoUrl && (
                  <img src={current.branding.logoUrl} alt="" className="h-8 max-w-24 object-contain" />
                )}
                Aperçu en ligne · {current.name}
              </span>
            }
            subtitle="Ce que la section Bon Plan de ce site affiche en ce moment, en français. Cliquez sur un site ci-dessus pour changer."
            actions={
              <Link
                to="/sites/$id"
                params={{ id: current.id }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:text-brand-700"
              >
                Réglages du site <ArrowRight className="size-3.5" />
              </Link>
            }
          >
            {promos.isPending || articles.isPending ? (
              <Loading />
            ) : (
              <SitePreview
                key={current.id}
                sections={currentSections}
                live={live}
                routeBase={current.routeBase}
                color={current.branding.color ?? '#0b2a4a'}
              />
            )}
          </Card>
        </div>
      )}
    </>
  );
}

function SitePreview({
  sections,
  live,
  routeBase,
  color,
}: {
  sections: Section[];
  live: Live;
  routeBase: string;
  color: string;
}) {
  if (!sections.length) {
    return (
      <EmptyState icon={Globe} title="Aucune section visible">
        Ce site n’a pas encore de section Bon Plan. Ajoutez-en une dans Sites & sections.
      </EmptyState>
    );
  }
  const base = routeBase.replace(/\/+$/, '');
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-surface animate-fade-in">
      {/* The site's Bon Plan menu, as served by GET /v1/sites/{site}/sections */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-3">
        <span className="mr-1 text-xs font-semibold tracking-wide text-slate-400 uppercase">Menu</span>
        {sections.map((s) => (
          <span
            key={s.id}
            style={{ backgroundColor: color }}
            className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium text-white"
          >
            {s.titles.fr ?? s.slug}
            {s.type === 'link' && <ExternalLink className="size-3 text-accent-400" />}
          </span>
        ))}
      </div>

      <div className="space-y-7 p-4 sm:p-6">
        {sections.map((s) => (
          <section key={s.id}>
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h3 className="font-semibold text-slate-900">{s.titles.fr ?? s.slug}</h3>
              <code className="text-xs text-slate-400">{s.type === 'link' ? s.linkUrl : `${base}/${s.slug}`}</code>
            </div>
            {s.type === 'link' ? (
              <p className="text-sm text-slate-500">Lien vers une page du site lui-même : pas de contenu dans l’API.</p>
            ) : s.type === 'promotions' ? (
              <Promotions items={inSection(live.promotions, s.id)} />
            ) : (
              <Articles items={inSection(live.articles, s.id)} />
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

const Nothing = () => (
  <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-400">
    Rien en ligne dans cette section.
  </p>
);

function Promotions({ items }: { items: Promotion[] }) {
  if (!items.length) return <Nothing />;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-6 stagger">
      {items.map((p) => {
        const t = fr(p.translations);
        const img = p.image?.variants.find((v) => v.format === 'webp' && v.width <= 480) ?? p.image;
        return (
          <Link
            key={p.id}
            to="/promotions/$id"
            params={{ id: p.id }}
            className="group overflow-hidden rounded-xl bg-white shadow-card ring-1 ring-slate-200 transition duration-300 hover:-translate-y-1 hover:shadow-lift"
          >
            {img?.url ? (
              <div className="aspect-[4/5] overflow-hidden">
                <img
                  src={img.url}
                  alt={t?.title ?? ''}
                  loading="lazy"
                  className="size-full object-cover transition duration-500 group-hover:scale-105"
                />
              </div>
            ) : (
              <div className="flex aspect-[4/5] flex-col bg-gradient-to-br from-navy-800 to-brand-600 p-3 text-white">
                <Megaphone className="size-5 text-accent-400" />
                <p className="mt-auto line-clamp-5 text-xs text-white/80">{t?.excerpt}</p>
              </div>
            )}
            <div className="p-2">
              <p className="line-clamp-2 text-xs font-semibold text-slate-800">{t?.title}</p>
              {t?.badge && <p className="mt-0.5 text-[11px] text-brand-600">{t.badge}</p>}
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function Articles({ items }: { items: Article[] }) {
  if (!items.length) return <Nothing />;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 stagger">
      {items.slice(0, 6).map((a) => {
        const t = fr(a.translations);
        const img = a.cover?.variants.find((v) => v.format === 'webp' && v.width <= 480) ?? a.cover;
        return (
          <li key={a.id}>
            <Link
              to="/articles/$id"
              params={{ id: a.id }}
              className="flex gap-3 rounded-xl bg-white p-3 shadow-card ring-1 ring-slate-200 transition hover:shadow-lift"
            >
              {img?.url ? (
                <img src={img.url} alt="" className="size-16 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="flex size-16 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                  <Newspaper className="size-6" />
                </span>
              )}
              <div className="min-w-0">
                <p className="line-clamp-2 text-sm font-semibold text-slate-800">{t?.title}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {formatDate(a.publishAt)}
                  {a.author ? ` · ${a.author}` : ''}
                </p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
