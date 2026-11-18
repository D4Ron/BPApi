import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthGate } from './auth.tsx';
import './index.css';
import { Layout } from './layout.tsx';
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
