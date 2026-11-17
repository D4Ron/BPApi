import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { api, type ModuleInfo, type Promotion, type Site } from '../api.ts';
import { useMe } from '../auth.tsx';
import { Badge, Card, PageTitle } from '../ui.tsx';

export function DashboardPage() {
  const me = useMe();
  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  const promos = useQuery({
    queryKey: ['promotions', 'dashboard'],
    queryFn: () => api<{ items: Promotion[]; total: number }>('GET', '/promotions?limit=200'),
  });
  const modules = useQuery({ queryKey: ['modules'], queryFn: () => api<ModuleInfo[]>('GET', '/modules') });
  const visible = promos.data?.items.filter((p) => p.visible).length ?? 0;
  const review = promos.data?.items.filter((p) => p.status === 'in_review').length ?? 0;

  return (
    <>
      <PageTitle>Bonjour{me.name ? `, ${me.name}` : ''}</PageTitle>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Sites" value={sites.data?.length} to="/sites" />
        <Stat label="Promotions visibles" value={promos.data ? visible : undefined} to="/promotions" />
        <Stat label="En relecture" value={promos.data ? review : undefined} to="/promotions" />
      </div>
      <Card title="Modules par site" className="mt-6">
        <div className="space-y-3">
          {modules.data?.map((m) => (
            <div key={m.key} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-56 font-medium">{m.name}</span>
              {m.status === 'planned' ? (
                <Badge color="amber">Pas encore disponible</Badge>
              ) : (
                m.sites
                  .filter((s) => s.enabled)
                  .map((s) => (
                    <Badge key={s.siteId} color="green">
                      {sites.data?.find((x) => x.id === s.siteId)?.slug ?? '…'}
                    </Badge>
                  ))
              )}
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

function Stat({ label, value, to }: { label: string; value: number | undefined; to: string }) {
  return (
    <Link to={to} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm hover:border-brand-600">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-3xl font-bold">{value ?? '…'}</p>
    </Link>
  );
}
