import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Newspaper, Plus } from 'lucide-react';
import { useState } from 'react';
import { type Article, api, formatDate, type Site, statusLabels } from '../../api.ts';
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

export function ArticlesPage() {
  const [siteId, setSiteId] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  const params = new URLSearchParams({ limit: '100' });
  if (siteId) params.set('siteId', siteId);
  if (status) params.set('status', status);
  if (q) params.set('q', q);
  const list = useQuery({
    queryKey: ['articles', siteId, status, q],
    queryFn: () => api<{ items: Article[]; total: number }>('GET', `/articles?${params}`),
  });
  const slug = (id: string | null) => sites.data?.find((s) => s.id === id)?.slug ?? '…';
  return (
    <>
      <PageTitle
        subtitle="Actualités saisies ici ou reçues des sites partenaires par l’API d’ingestion."
        actions={
          <Link to="/articles/$id" params={{ id: 'nouveau' }} className={linkButton}>
            <Plus className="size-4" /> Nouvel article
          </Link>
        }
      >
        Actualités
      </PageTitle>
      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Select value={siteId} onChange={(e) => setSiteId(e.target.value)} aria-label="Site">
            <option value="">Tous les sites</option>
            {sites.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Statut">
            <option value="">Tous les statuts</option>
            {Object.entries(statusLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Input placeholder="Rechercher un titre" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <ErrorBox error={list.error} />
        {list.isPending ? (
          <Loading />
        ) : list.data?.items.length === 0 ? (
          <EmptyState icon={Newspaper} title="Aucun article">
            Modifiez les filtres ou créez-en un nouveau.
          </EmptyState>
        ) : (
          <Table head={['Titre', 'Statut', 'Origine', 'Sites', 'Publication', 'Modifié']}>
            {list.data?.items.map((a) => {
              const t = a.translations.find((x) => x.locale === 'fr') ?? a.translations[0];
              return (
                <tr key={a.id}>
                  <Td>
                    <Link
                      to="/articles/$id"
                      params={{ id: a.id }}
                      className="font-medium text-brand-700 hover:underline"
                    >
                      {t?.title}
                    </Link>
                    {a.author && <div className="text-xs text-slate-500">{a.author}</div>}
                  </Td>
                  <Td>
                    <Badge color={a.status === 'published' ? 'green' : a.status === 'in_review' ? 'amber' : 'slate'}>
                      {statusLabels[a.status]}
                    </Badge>
                  </Td>
                  <Td className="text-xs">{a.source === 'ingest' ? `API (${slug(a.sourceSiteId)})` : 'Admin'}</Td>
                  <Td className="text-xs">{[...new Set(a.placements.map((p) => slug(p.siteId)))].join(', ') || '—'}</Td>
                  <Td className="text-xs whitespace-nowrap">{formatDate(a.publishAt)}</Td>
                  <Td className="text-xs whitespace-nowrap">{formatDate(a.updatedAt)}</Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
    </>
  );
}
