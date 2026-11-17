import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, formatDate } from '../api.ts';
import { Button, Card, ErrorBox, Input, Loading, PageTitle, Table, Td } from '../ui.tsx';

type Entry = {
  id: string;
  at: string;
  actorEmail: string | null;
  actorKeyId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: Record<string, unknown>;
};

export function AuditPage() {
  const [action, setAction] = useState('');
  const q = useInfiniteQuery({
    queryKey: ['audit', action],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ limit: '50' });
      if (pageParam) p.set('before', pageParam);
      if (action) p.set('action', action);
      return api<{ items: Entry[]; nextBefore: string | null }>('GET', `/audit?${p}`);
    },
    getNextPageParam: (last) => last.nextBefore,
  });
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <PageTitle>Journal d'audit</PageTitle>
      <Card>
        <div className="mb-4 max-w-xs">
          <Input
            placeholder="Filtrer par action (ex. module.enable)"
            value={action}
            onChange={(e) => setAction(e.target.value.trim())}
          />
        </div>
        <ErrorBox error={q.error} />
        {q.isPending ? (
          <Loading />
        ) : (
          <Table head={['Date', 'Auteur', 'Action', 'Cible', 'Détails']}>
            {rows.map((r) => (
              <tr key={r.id}>
                <Td className="whitespace-nowrap">{formatDate(r.at)}</Td>
                <Td>{r.actorEmail ?? (r.actorKeyId ? `clé ${r.actorKeyId.slice(0, 8)}` : '—')}</Td>
                <Td>
                  <code>{r.action}</code>
                </Td>
                <Td className="text-xs">
                  {r.targetType} {r.targetId?.slice(0, 13)}
                </Td>
                <Td>
                  <code className="text-xs break-all text-slate-600">{JSON.stringify(r.details)}</code>
                </Td>
              </tr>
            ))}
          </Table>
        )}
        {q.hasNextPage && (
          <Button
            variant="secondary"
            className="mt-4"
            onClick={() => q.fetchNextPage()}
            disabled={q.isFetchingNextPage}
          >
            Plus ancien
          </Button>
        )}
      </Card>
    </>
  );
}
