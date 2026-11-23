/** App shell: navy sidebar, top bar with live API status, animated page transitions. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import {
  BookOpen,
  Globe,
  LayoutDashboard,
  LogOut,
  type LucideIcon,
  Megaphone,
  Menu,
  Newspaper,
  Puzzle,
  ScrollText,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { type Article, api, formatDate, IS_DEMO } from './api.ts';
import { useMe } from './auth.tsx';
import { Brand } from './brand.tsx';
import { Avatar, cx } from './ui.tsx';

type NavItem = { to: string; label: string; icon: LucideIcon; badge?: number | undefined; exact?: boolean };

function ApiStatus() {
  const q = useQuery({
    queryKey: ['readyz'],
    queryFn: async () => (await fetch('/readyz')).ok,
    enabled: !IS_DEMO,
    refetchInterval: 30_000,
    retry: false,
  });
  const ok = q.data === true;
  return (
    <span
      className={cx(
        'inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ring-1',
        q.isPending
          ? 'bg-slate-50 text-slate-500 ring-slate-200'
          : ok
            ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
            : 'bg-red-50 text-red-700 ring-red-200',
      )}
    >
      <span
        className={cx(
          'size-2 rounded-full',
          q.isPending ? 'bg-slate-400' : ok ? 'bg-emerald-500 animate-pulse-dot' : 'bg-red-500',
        )}
      />
      {q.isPending ? 'Vérification…' : ok ? 'API en ligne' : 'API dégradée'}
    </span>
  );
}

function NavSection({ title, items, onNavigate }: { title: string; items: NavItem[]; onNavigate: () => void }) {
  return (
    <div className="space-y-1">
      <p className="px-3 pt-5 pb-1.5 text-[11px] font-semibold tracking-[0.12em] text-white/40 uppercase">{title}</p>
      {items.map(({ to, label, icon: Icon, badge, exact }) => (
        <Link
          key={to}
          to={to}
          onClick={onNavigate}
          activeOptions={{ exact: exact ?? false }}
          className="group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-white/70 transition-all duration-200 hover:bg-white/5 hover:text-white"
          activeProps={{
            className:
              'bg-white/10 !text-white shadow-inner before:absolute before:top-2 before:bottom-2 before:-left-3 before:w-1 before:rounded-r-full before:bg-oseor-red',
          }}
        >
          <Icon className="size-[18px] shrink-0 transition-transform duration-200 group-hover:scale-110" aria-hidden />
          <span className="flex-1">{label}</span>
          {badge ? (
            <span className="rounded-full bg-oseor-red px-2 py-0.5 text-[11px] font-bold text-white animate-scale-in">
              {badge}
            </span>
          ) : null}
        </Link>
      ))}
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const me = useMe();
  const qc = useQueryClient();
  const queue = useQuery({
    queryKey: ['articles', 'queue'],
    queryFn: () => api<{ items: Article[]; total: number }>('GET', '/articles?status=in_review&limit=100'),
    refetchInterval: 60_000,
  });
  const logout = useMutation({
    mutationFn: () => api('POST', '/auth/logout'),
    onSettled: () => qc.setQueryData(['me'], null),
  });
  const isSuper = me.role === 'super_admin';
  return (
    <div className="flex h-full flex-col bg-gradient-to-b from-navy-900 via-navy-800 to-navy-900 px-3 py-5 text-white">
      <div className="px-2">
        <Brand />
      </div>
      <nav className="mt-3 flex-1 overflow-y-auto pr-1">
        <NavSection
          title="Contenu"
          onNavigate={onNavigate}
          items={[
            { to: '/', label: 'Tableau de bord', icon: LayoutDashboard, exact: true },
            { to: '/promotions', label: 'Promotions', icon: Megaphone },
            { to: '/articles', label: 'Actualités', icon: Newspaper },
            { to: '/moderation', label: 'Modération', icon: ShieldCheck, badge: queue.data?.total },
          ]}
        />
        <NavSection
          title="Configuration"
          onNavigate={onNavigate}
          items={[
            { to: '/sites', label: 'Sites & sections', icon: Globe },
            { to: '/modules', label: 'Modules', icon: Puzzle },
          ]}
        />
        {isSuper && (
          <NavSection
            title="Administration"
            onNavigate={onNavigate}
            items={[
              { to: '/users', label: 'Utilisateurs', icon: Users },
              { to: '/audit', label: "Journal d'audit", icon: ScrollText },
            ]}
          />
        )}
      </nav>
      <div className="mt-4 rounded-2xl bg-white/5 p-3 ring-1 ring-white/10">
        <div className="flex items-center gap-3">
          <Avatar name={me.name ?? me.email} className="ring-navy-800" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{me.name ?? me.email}</p>
            <p className="truncate text-xs text-white/55">{isSuper ? 'Super administrateur' : 'Éditeur'}</p>
          </div>
          <Link
            to="/securite"
            onClick={onNavigate}
            className="rounded-lg p-1.5 text-white/60 transition hover:bg-white/10 hover:text-white"
            title="Mon compte"
          >
            <UserCog className="size-4" />
          </Link>
          <button
            type="button"
            onClick={() => logout.mutate()}
            className="rounded-lg p-1.5 text-white/60 transition hover:bg-white/10 hover:text-white"
            title="Se déconnecter"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function Layout() {
  const [open, setOpen] = useState(false);
  const path = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    if (path) setOpen(false);
  }, [path]);

  return (
    <div className="min-h-screen lg:pl-72">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 lg:block">
        <Sidebar onNavigate={() => {}} />
      </aside>
      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Fermer le menu"
            className="absolute inset-0 bg-navy-950/60 backdrop-blur-sm animate-fade-in"
            onClick={() => setOpen(false)}
          />
          <aside className="relative h-full w-72 animate-slide-in shadow-2xl">
            <Sidebar onNavigate={() => setOpen(false)} />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute top-5 -right-12 rounded-xl bg-white/90 p-2 text-navy-800 shadow"
              aria-label="Fermer"
            >
              <X className="size-5" />
            </button>
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6 lg:px-10">
          <button
            type="button"
            className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Ouvrir le menu"
          >
            <Menu className="size-5" />
          </button>
          <div className="lg:hidden">
            <Brand light={false} />
          </div>
          <div className="flex-1" />
          {IS_DEMO ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-accent-300/40 px-3 py-1 text-xs font-semibold text-navy-800 ring-1 ring-accent-400">
              <span className="size-2 rounded-full bg-accent-500" /> Démo
            </span>
          ) : (
            <ApiStatus />
          )}
          {!IS_DEMO && (
            <a
              href="/docs"
              target="_blank"
              rel="noreferrer"
              className="hidden items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-600 shadow-card transition hover:-translate-y-px hover:text-brand-700 sm:inline-flex"
            >
              <BookOpen className="size-4" /> Documentation API
            </a>
          )}
        </div>
      </header>

      {IS_DEMO && <DemoBanner />}
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-10">
        <PageTransition key={path}>
          <Outlet />
        </PageTransition>
      </main>
    </div>
  );
}

const PageTransition = ({ children }: { children: ReactNode }) => <div className="animate-fade-up">{children}</div>;

/** Demo build only: says plainly that this is a snapshot and nothing is saved. */
function DemoBanner() {
  const [takenAt, setTakenAt] = useState<string | null>(null);
  useEffect(() => {
    if (import.meta.env.VITE_DEMO === 'true') void import('./demo/mock.ts').then((m) => setTakenAt(m.DEMO_TAKEN_AT));
  }, []);
  return (
    <div className="border-b border-accent-400/60 bg-accent-300/30 px-4 py-2 text-center text-sm text-navy-800">
      <strong>Démo</strong> : données réelles copiées le {takenAt ? formatDate(takenAt) : '…'}. Vous pouvez tout
      parcourir ; les modifications ne sont pas enregistrées.
    </div>
  );
}
