import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Megaphone, Plus } from 'lucide-react';
import { useState } from 'react';
import { api, formatDate, type Promotion, type Site, statusLabels } from '../../api.ts';
import {
  Badge,
  Card,
  EmptyState,
  ErrorBox,
  Input,
  Loading,
  linkButton,
  PageTitle,
  Select,
  Table,
  Td,
} from '../../ui.tsx';

export function PromotionsPage() {
  const [siteId, setSiteId] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  const params = new URLSearchParams({ limit: '100' });
  if (siteId) params.set('siteId', siteId);
  if (status) params.set('status', status);
  if (q) params.set('q', q);
  const promos = useQuery({
    queryKey: ['promotions', siteId, status, q],
    queryFn: () => api<{ items: Promotion[]; total: number }>('GET', `/promotions?${params}`),
  });
  const slug = (id: string) => sites.data?.find((s) => s.id === id)?.slug ?? '…';
  return (
    <>
      <PageTitle
        subtitle="Affiches ZenCard et cartes d’offres, publiées une fois et diffusées sur plusieurs sites."
        actions={
          <Link to="/promotions/$id" params={{ id: 'nouvelle' }} className={linkButton}>
            <Plus className="size-4" /> Nouvelle promotion
          </Link>
        }
      >
        Promotions
      </PageTitle>
      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Select value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            <option value="">Tous les sites</option>
            {sites.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Tous les statuts</option>
            {Object.entries(statusLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Input placeholder="Rechercher un titre" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <ErrorBox error={promos.error} />
        {promos.isPending ? (
          <Loading />
        ) : promos.data?.items.length === 0 ? (
          <EmptyState icon={Megaphone} title="Aucune promotion">
            Modifiez les filtres ou créez-en un nouveau.
          </EmptyState>
        ) : (
          <Table head={['', 'Titre', 'Type', 'Statut', 'Sites', 'Fenêtre', 'Modifiée']}>
            {promos.data?.items.map((p) => {
              const t = p.translations.find((x) => x.locale === 'fr') ?? p.translations[0];
              const thumb = p.image?.variants.find((v) => v.format === 'webp' && v.width <= 480) ?? p.image;
              return (
                <tr key={p.id}>
                  <Td>
                    {thumb?.url ? (
                      <img src={thumb.url} alt="" className="h-12 w-12 rounded object-cover" />
                    ) : (
                      <div className="h-12 w-12 rounded bg-slate-100" />
                    )}
                  </Td>
                  <Td>
                    <Link
                      to="/promotions/$id"
                      params={{ id: p.id }}
                      className="font-medium text-brand-700 hover:underline"
                    >
                      {t?.title}
                    </Link>
                    {p.featured && <span className="ml-2 text-xs text-amber-700">★ mise en avant</span>}
                  </Td>
                  <Td>{p.kind === 'poster' ? 'Affiche' : 'Carte'}</Td>
                  <Td className="space-y-1">
                    <Badge color={p.status === 'published' ? 'green' : p.status === 'in_review' ? 'amber' : 'slate'}>
                      {statusLabels[p.status]}
                    </Badge>
                    {p.status === 'published' && !p.visible && (
                      <div className="text-xs text-slate-500">hors fenêtre</div>
                    )}
                  </Td>
                  <Td className="text-xs">
                    {[...new Set(p.placements.map((pl) => slug(pl.siteId)))].join(', ') || '—'}
                  </Td>
                  <Td className="text-xs whitespace-nowrap">
                    {formatDate(p.publishAt)}
                    {p.unpublishAt && <> → {formatDate(p.unpublishAt)}</>}
                  </Td>
                  <Td className="text-xs whitespace-nowrap">{formatDate(p.updatedAt)}</Td>
                </tr>
              );
            })}
          </Table>
        )}
        {promos.data && promos.data.total > promos.data.items.length && (
          <p className="mt-3 text-xs text-slate-500">
            {promos.data.items.length} sur {promos.data.total}. Affinez les filtres.
          </p>
        )}
      </Card>
    </>
  );
}
