import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { api, type Site } from '../api.ts';
import { useMe } from '../auth.tsx';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, PageTitle, Table, Td } from '../ui.tsx';

export function SitesPage() {
  const me = useMe();
  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageTitle
        subtitle="Les sites du groupe qui lisent l’API : langues, origines autorisées, sections et clés."
        actions={me.role === 'super_admin' && <Button onClick={() => setCreating(true)}>Nouveau site</Button>}
      >
        Sites
      </PageTitle>
      {creating && <NewSite onDone={() => setCreating(false)} />}
      <Card>
        {sites.isPending ? (
          <Loading />
        ) : (
          <Table head={['Site', 'Langues', 'Base', 'Origines autorisées', 'Webhook']}>
            {sites.data?.map((s) => (
              <tr key={s.id}>
                <Td>
                  <Link to="/sites/$id" params={{ id: s.id }} className="font-medium text-brand-700 hover:underline">
                    {s.name}
                  </Link>
                  <div className="text-xs text-slate-500">{s.slug}</div>
                </Td>
                <Td>{s.locales.join(', ')}</Td>
                <Td>
                  <code>{s.routeBase}</code>
                </Td>
                <Td>{s.allowedOrigins.length ? s.allowedOrigins.join(', ') : <Badge color="amber">aucune</Badge>}</Td>
                <Td>{s.revalidateWebhookUrl ? <Badge color="green">configuré</Badge> : <Badge>—</Badge>}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}

function NewSite({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () => api<Site>('POST', '/sites', { slug, name }),
    onSuccess: (s) => {
      qc.invalidateQueries({ queryKey: ['sites'] });
      onDone();
      navigate({ to: '/sites/$id', params: { id: s.id } });
    },
  });
  return (
    <Card title="Nouveau site" className="mb-6">
      <form
        className="grid gap-4 sm:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label="Identifiant (slug)" hint="ex. diwa">
          <Input required pattern="[a-z0-9-]+" value={slug} onChange={(e) => setSlug(e.target.value)} />
        </Field>
        <Field label="Nom">
          <Input required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="flex items-end gap-2">
          <Button type="submit" disabled={create.isPending}>
            Créer
          </Button>
          <Button variant="ghost" onClick={onDone}>
            Annuler
          </Button>
        </div>
      </form>
      <div className="mt-3">
        <ErrorBox error={create.error} />
      </div>
    </Card>
  );
}
