import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRoute, createRouter, Link, Outlet, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthGate, LogoutButton, useMe } from './auth.tsx';
import './index.css';
import { ArticleEditPage } from './modules/articles/ArticleEdit.tsx';
import { ArticlesPage } from './modules/articles/ArticleList.tsx';
import { PromotionEditPage } from './modules/promotions/PromotionEdit.tsx';
import { PromotionsPage } from './modules/promotions/PromotionList.tsx';
import { TenderEditPage } from './modules/tenders/TenderEdit.tsx';
import { TendersPage } from './modules/tenders/TenderList.tsx';
import { AuditPage } from './pages/Audit.tsx';
import { DashboardPage } from './pages/Dashboard.tsx';
import { ModerationPage } from './pages/Moderation.tsx';
import { ModulesPage } from './pages/Modules.tsx';
import { SecurityPage } from './pages/Security.tsx';
import { SiteDetailPage } from './pages/SiteDetail.tsx';
import { SitesPage } from './pages/Sites.tsx';
import { UsersPage } from './pages/Users.tsx';

function Layout() {
  const me = useMe();
  const nav: [string, string, boolean][] = [
    ['/', 'Tableau de bord', true],
    ['/promotions', 'Promotions', true],
    ['/articles', 'Actualités', true],
    ['/tenders', "Appels d'offres", true],
    ['/moderation', 'Modération', true],
    ['/sites', 'Sites & sections', true],
    ['/modules', 'Modules', true],
    ['/users', 'Utilisateurs', me.role === 'super_admin'],
    ['/audit', "Journal d'audit", me.role === 'super_admin'],
    ['/securite', 'Mon compte', true],
  ];
  return (
    <div className="min-h-screen md:flex">
      <aside className="border-b border-slate-200 bg-white md:min-h-screen md:w-60 md:border-r md:border-b-0">
        <div className="px-4 py-4">
          <p className="text-lg font-bold text-brand-700">Bon Plan</p>
          <p className="truncate text-xs text-slate-500">
            {me.email} · {me.role === 'super_admin' ? 'super admin' : 'éditeur'}
          </p>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible">
          {nav
            .filter(([, , show]) => show)
            .map(([to, label]) => (
              <Link
                key={to}
                to={to}
                activeOptions={{ exact: to === '/' }}
                className="rounded-md px-3 py-2 text-sm whitespace-nowrap text-slate-700 hover:bg-slate-100"
                activeProps={{ className: 'bg-brand-50 font-medium text-brand-700' }}
              >
                {label}
              </Link>
            ))}
        </nav>
        <div className="hidden px-2 md:block">
          <LogoutButton />
        </div>
      </aside>
      <main className="flex-1 p-4 md:p-8">
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

const root = createRootRoute({ component: Layout });
export const routeTree = root.addChildren([
  createRoute({ getParentRoute: () => root, path: '/', component: DashboardPage }),
  createRoute({ getParentRoute: () => root, path: '/promotions', component: PromotionsPage }),
  createRoute({ getParentRoute: () => root, path: '/promotions/$id', component: PromotionEditPage }),
  createRoute({ getParentRoute: () => root, path: '/articles', component: ArticlesPage }),
  createRoute({ getParentRoute: () => root, path: '/articles/$id', component: ArticleEditPage }),
  createRoute({ getParentRoute: () => root, path: '/tenders', component: TendersPage }),
  createRoute({ getParentRoute: () => root, path: '/tenders/$id', component: TenderEditPage }),
  createRoute({ getParentRoute: () => root, path: '/moderation', component: ModerationPage }),
  createRoute({ getParentRoute: () => root, path: '/sites', component: SitesPage }),
  createRoute({ getParentRoute: () => root, path: '/sites/$id', component: SiteDetailPage }),
  createRoute({ getParentRoute: () => root, path: '/modules', component: ModulesPage }),
  createRoute({ getParentRoute: () => root, path: '/users', component: UsersPage }),
  createRoute({ getParentRoute: () => root, path: '/audit', component: AuditPage }),
  createRoute({ getParentRoute: () => root, path: '/securite', component: SecurityPage }),
]);
const router = createRouter({ routeTree, basepath: '/admin' });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthGate>
        <RouterProvider router={router} />
      </AuthGate>
    </QueryClientProvider>
  </StrictMode>,
);
