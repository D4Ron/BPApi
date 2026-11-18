import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, formatDate, type Site, type User } from '../api.ts';
import { useMe } from '../auth.tsx';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ErrorBox,
  Field,
  Input,
  Loading,
  PageTitle,
  Select,
  Table,
  Td,
} from '../ui.tsx';

export function UsersPage() {
  const me = useMe();
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('GET', '/users') });
  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: object }) => api('PATCH', `/users/${id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
  });
  const resetTotp = useMutation({
    mutationFn: (id: string) => api('POST', `/users/${id}/reset-totp`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
  });
  return (
    <>
      <PageTitle subtitle="Super administrateurs et éditeurs, avec les sites que chacun gère.">Utilisateurs</PageTitle>
      <NewUser sites={sites.data ?? []} />
      <Card className="mt-6">
        {users.isPending ? (
          <Loading />
        ) : (
          <Table head={['E-mail', 'Rôle', 'Sites', '2FA', 'Dernière connexion', '']}>
            {users.data?.map((u) => (
              <tr key={u.id} className={u.disabled ? 'opacity-50' : ''}>
                <Td>
                  {u.email}
                  {u.name && <div className="text-xs text-slate-500">{u.name}</div>}
                </Td>
                <Td>{u.role === 'super_admin' ? <Badge color="brand">super admin</Badge> : <Badge>éditeur</Badge>}</Td>
                <Td>
                  {u.role === 'editor' ? (
                    <SiteScope
                      user={u}
                      sites={sites.data ?? []}
                      onChange={(siteIds) => patch.mutate({ id: u.id, body: { siteIds } })}
                    />
                  ) : (
                    'tous'
                  )}
                </Td>
                <Td>
                  {u.totpEnabled ? (
                    <Badge color="green">active</Badge>
                  ) : (
                    <Badge color={u.role === 'super_admin' ? 'amber' : 'slate'}>non</Badge>
                  )}
                </Td>
                <Td>{formatDate(u.lastLoginAt)}</Td>
                <Td className="space-x-1 whitespace-nowrap">
                  {u.id !== me.id && (
                    <Button variant="ghost" onClick={() => patch.mutate({ id: u.id, body: { disabled: !u.disabled } })}>
                      {u.disabled ? 'Réactiver' : 'Désactiver'}
                    </Button>
                  )}
                  {u.totpEnabled && u.id !== me.id && (
                    <Button
                      variant="ghost"
                      onClick={() => confirm(`Réinitialiser la 2FA de ${u.email} ?`) && resetTotp.mutate(u.id)}
                    >
                      Réinit. 2FA
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
        <div className="mt-3">
          <ErrorBox error={users.error ?? patch.error ?? resetTotp.error} />
        </div>
      </Card>
    </>
  );
}

function SiteScope({ user, sites, onChange }: { user: User; sites: Site[]; onChange: (ids: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      {sites.map((s) => (
        <Checkbox
          key={s.id}
          label={s.slug}
          checked={user.siteIds.includes(s.id)}
          onChange={(v) => onChange(v ? [...user.siteIds, s.id] : user.siteIds.filter((x) => x !== s.id))}
        />
      ))}
    </div>
  );
}

function NewUser({ sites }: { sites: Site[] }) {
  const qc = useQueryClient();
  const empty = {
    email: '',
    name: '',
    password: '',
    role: 'editor' as 'editor' | 'super_admin',
    siteIds: [] as string[],
  };
  const [f, setF] = useState(empty);
  const create = useMutation({
    mutationFn: () => api('POST', '/users', { ...f, name: f.name || null }),
    onSuccess: () => {
      setF(empty);
      qc.invalidateQueries({ queryKey: ['users'] });
    },
  });
  return (
    <Card title="Nouvel utilisateur">
      <form
        className="grid gap-4 md:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label="E-mail">
          <Input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="Nom">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Mot de passe initial" hint="12 caractères minimum">
          <Input
            type="password"
            minLength={12}
            required
            autoComplete="new-password"
            value={f.password}
            onChange={(e) => setF({ ...f, password: e.target.value })}
          />
        </Field>
        <Field label="Rôle">
          <Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as 'editor' | 'super_admin' })}>
            <option value="editor">Éditeur</option>
            <option value="super_admin">Super admin (2FA obligatoire)</option>
          </Select>
        </Field>
        {f.role === 'editor' && (
          <div className="md:col-span-4">
            <span className="text-sm font-medium text-slate-700">Sites gérés</span>
            <div className="mt-1 flex flex-wrap gap-3">
              {sites.map((s) => (
                <Checkbox
                  key={s.id}
                  label={s.name}
                  checked={f.siteIds.includes(s.id)}
                  onChange={(v) =>
                    setF({ ...f, siteIds: v ? [...f.siteIds, s.id] : f.siteIds.filter((x) => x !== s.id) })
                  }
                />
              ))}
            </div>
          </div>
        )}
        <div className="md:col-span-4">
          <Button type="submit" disabled={create.isPending}>
            Créer
          </Button>
        </div>
      </form>
      <div className="mt-3">
        <ErrorBox error={create.error} />
      </div>
    </Card>
  );
}
