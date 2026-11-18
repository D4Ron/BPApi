import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { FileText, Plus } from 'lucide-react';
import { useState } from 'react';
import { api, formatDate, phaseLabels, type Site, statusLabels, type Tender } from '../../api.ts';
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

export function TendersPage() {
  const [siteId, setSiteId] = useState('');
  const [phase, setPhase] = useState('');
  const [q, setQ] = useState('');
  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  const params = new URLSearchParams({ limit: '100' });
  if (siteId) params.set('siteId', siteId);
  if (phase) params.set('phase', phase);
  if (q) params.set('q', q);
  const list = useQuery({
    queryKey: ['tenders', siteId, phase, q],
    queryFn: () => api<{ items: Tender[]; total: number }>('GET', `/tenders?${params}`),
  });
  const name = (id: string) => sites.data?.find((s) => s.id === id)?.name ?? '…';
  return (
    <>
      <PageTitle
        subtitle="Appels d’offres des sociétés du groupe, avec leurs consignes de réponse."
        actions={
          <Link to="/tenders/$id" params={{ id: 'nouveau' }} className={linkButton}>
            <Plus className="size-4" /> Nouvel appel d'offres
          </Link>
        }
      >
        Appels d'offres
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
          <Select value={phase} onChange={(e) => setPhase(e.target.value)} aria-label="Phase">
            <option value="">Toutes les phases</option>
            {Object.entries(phaseLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Input placeholder="Référence ou intitulé" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <ErrorBox error={list.error} />
        {list.isPending ? (
          <Loading />
        ) : list.data?.items.length === 0 ? (
          <EmptyState icon={FileText} title="Aucun appel d'offres">
            Modifiez les filtres ou créez-en un nouveau.
          </EmptyState>
        ) : (
          <Table head={['Référence', 'Intitulé', 'Émetteur', 'Phase', 'Statut', 'Date limite']}>
            {list.data?.items.map((t) => {
              const tr = t.translations.find((x) => x.locale === 'fr') ?? t.translations[0];
              return (
                <tr key={t.id}>
                  <Td>
                    <Link to="/tenders/$id" params={{ id: t.id }} className="font-mono text-brand-700 hover:underline">
                      {t.reference}
                    </Link>
                  </Td>
                  <Td>{tr?.title}</Td>
                  <Td className="text-xs">{name(t.ownerSiteId)}</Td>
                  <Td>
                    <Badge
                      color={
                        t.effectivePhase === 'open' ? 'green' : t.effectivePhase === 'evaluating' ? 'amber' : 'slate'
                      }
                    >
                      {phaseLabels[t.effectivePhase]}
                    </Badge>
                  </Td>
                  <Td className="text-xs">{statusLabels[t.status]}</Td>
                  <Td className="text-xs whitespace-nowrap">{t.deadline ? formatDate(t.deadline) : 'Ouvert'}</Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
    </>
  );
}
