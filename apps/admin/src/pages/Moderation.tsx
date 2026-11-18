/** Moderation queue: ingested articles waiting for review (CLAUDE.md §5). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ShieldCheck } from 'lucide-react';
import { type Article, api, formatDate, type Site } from '../api.ts';
import { Button, Card, EmptyState, ErrorBox, Loading, PageTitle } from '../ui.tsx';

export function ModerationPage() {
  const qc = useQueryClient();
  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  const queue = useQuery({
    queryKey: ['articles', 'queue'],
    queryFn: () => api<{ items: Article[]; total: number }>('GET', '/articles?status=in_review&limit=100'),
  });
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approve' | 'reject' }) =>
      api('POST', `/articles/${id}/moderate`, { decision }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['articles'] }),
  });
  const name = (id: string | null) => sites.data?.find((s) => s.id === id)?.name ?? '—';
  return (
    <>
      <PageTitle subtitle="Articles reçus par l’API d’ingestion ou passés en relecture. Rien n’est visible sur les sites avant approbation, sauf publication automatique.">
        Modération
      </PageTitle>
      <ErrorBox error={queue.error ?? decide.error} />
      {queue.isPending ? (
        <Loading />
      ) : queue.data?.items.length === 0 ? (
        <Card>
          <EmptyState icon={ShieldCheck} title="Rien à relire">
            Tout est à jour. Les nouveaux articles reçus apparaîtront ici.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-4">
          {queue.data?.items.map((a) => {
            const t = a.translations.find((x) => x.locale === 'fr') ?? a.translations[0];
            return (
              <Card
                key={a.id}
                title={t?.title}
                actions={
                  <>
                    <Link
                      to="/articles/$id"
                      params={{ id: a.id }}
                      className="rounded-md px-3 py-2 text-sm text-slate-600 hover:bg-slate-100"
                    >
                      Ouvrir
                    </Link>
                    <Button
                      variant="secondary"
                      onClick={() => decide.mutate({ id: a.id, decision: 'reject' })}
                      disabled={decide.isPending}
                    >
                      Rejeter
                    </Button>
                    <Button
                      onClick={() => decide.mutate({ id: a.id, decision: 'approve' })}
                      disabled={decide.isPending}
                    >
                      Approuver et publier
                    </Button>
                  </>
                }
              >
                <p className="text-xs text-slate-500">
                  {a.source === 'ingest'
                    ? `Envoyé par ${name(a.sourceSiteId)} · ${a.externalId}`
                    : 'Saisi dans l’admin'}{' '}
                  · {formatDate(a.updatedAt)}
                </p>
                {t?.excerpt && <p className="mt-2 text-sm">{t.excerpt}</p>}
                {t?.bodyHtml && (
                  <div
                    className="mt-3 max-h-48 overflow-auto rounded bg-slate-50 p-3 text-sm"
                    // Rendered server-side from Markdown and sanitised to an allowlist.
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitised by the API
                    dangerouslySetInnerHTML={{ __html: t.bodyHtml }}
                  />
                )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
