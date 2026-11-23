/** Admin dashboard → Modules (CLAUDE.md §4.4): a card per module, a toggle per site, a generated settings form. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, formatDate, type ModuleInfo, type Site } from '../api.ts';
import { useMe } from '../auth.tsx';
import { Badge, Button, Card, Checkbox, ErrorBox, Field, Input, Loading, PageTitle, Select, Toggle } from '../ui.tsx';

type JsonSchemaProp = {
  type?: string;
  enum?: string[];
  title?: string;
  description?: string;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  format?: string;
};

export function ModulesPage() {
  const me = useMe();
  const modules = useQuery({ queryKey: ['modules'], queryFn: () => api<ModuleInfo[]>('GET', '/modules') });
  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  if (modules.isPending || sites.isPending) return <Loading />;
  return (
    <>
      <PageTitle
        subtitle={`Chaque fonctionnalité au-delà du socle est un module, activé site par site.${me.role !== 'super_admin' ? ' Seul un super administrateur peut changer ces réglages.' : ''}`}
      >
        Modules
      </PageTitle>
      <ErrorBox error={modules.error ?? sites.error} />
      <div className="space-y-6">
        {modules.data?.map((m) => (
          <ModuleCard
            key={m.key}
            m={m}
            sites={sites.data ?? []}
            all={modules.data ?? []}
            canEdit={me.role === 'super_admin'}
          />
        ))}
      </div>
    </>
  );
}

function ModuleCard({ m, sites, all, canEdit }: { m: ModuleInfo; sites: Site[]; all: ModuleInfo[]; canEdit: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const toggle = useMutation({
    mutationFn: ({ siteId, enabled }: { siteId: string; enabled: boolean }) =>
      api('PUT', `/sites/${siteId}/modules/${m.key}`, { enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['modules'] }),
  });
  const planned = m.status === 'planned';
  const deps = m.dependsOn.map((d) => all.find((x) => x.key === d)?.name ?? d);
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          {m.name} <code className="text-xs font-normal text-slate-500">{m.key}</code>
          {planned ? <Badge color="amber">Pas encore disponible</Badge> : <Badge color="green">Disponible</Badge>}
        </span>
      }
    >
      <p className="text-sm text-slate-600">{m.description}</p>
      {deps.length > 0 && <p className="mt-1 text-xs text-slate-500">Dépend de : {deps.join(', ')}</p>}
      {planned && (
        <p className="mt-2 text-sm text-amber-800">
          Ce module est prévu. Demandez-le à l'équipe technique ; son interrupteur s'activera une fois livré.
        </p>
      )}
      <ul className="mt-4 divide-y divide-slate-100">
        {m.sites.map((st) => {
          const site = sites.find((s) => s.id === st.siteId);
          return (
            <li key={st.siteId} className="py-2">
              <div className="flex flex-wrap items-center gap-3">
                <Toggle
                  label={`${m.name} sur ${site?.name ?? st.siteId}`}
                  checked={st.enabled}
                  disabled={!canEdit || planned || toggle.isPending}
                  onChange={(enabled) => toggle.mutate({ siteId: st.siteId, enabled })}
                />
                <span className="w-40 font-medium">{site?.name ?? '…'}</span>
                <span className="text-xs text-slate-500">
                  {st.enabled ? `activé le ${formatDate(st.enabledAt)}` : 'désactivé'}
                </span>
                <span className="flex-1" />
                {!planned && Object.keys((m.settingsJsonSchema.properties as object) ?? {}).length > 0 && (
                  <Button variant="ghost" onClick={() => setOpen(open === st.siteId ? null : st.siteId)}>
                    Réglages
                  </Button>
                )}
              </div>
              {open === st.siteId && <SettingsForm m={m} siteId={st.siteId} initial={st.settings} canEdit={canEdit} />}
            </li>
          );
        })}
      </ul>
      <div className="mt-2">
        <ErrorBox error={toggle.error} />
      </div>
    </Card>
  );
}

/** Form generated from the module's settings JSON Schema (booleans, numbers, enums, strings). */
function SettingsForm({
  m,
  siteId,
  initial,
  canEdit,
}: {
  m: ModuleInfo;
  siteId: string;
  initial: Record<string, unknown>;
  canEdit: boolean;
}) {
  const qc = useQueryClient();
  // Nested settings (the promotions page layout) have their own editor on the site page.
  const props = Object.fromEntries(
    Object.entries((m.settingsJsonSchema.properties ?? {}) as Record<string, JsonSchemaProp>).filter(
      ([, p]) => p.type !== 'object',
    ),
  );
  const [values, setValues] = useState<Record<string, unknown>>(initial);
  const save = useMutation({
    mutationFn: () => {
      const clean = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '' && v !== undefined));
      return api('PUT', `/sites/${siteId}/modules/${m.key}`, { settings: clean });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['modules'] }),
  });
  const set = (k: string, v: unknown) => setValues({ ...values, [k]: v });
  return (
    <form
      className="mt-3 grid gap-4 rounded-md bg-slate-50 p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {Object.entries(props).map(([k, p]) => {
        const label = p.title ?? k;
        const v = values[k];
        if (p.type === 'boolean') {
          return (
            <Checkbox key={k} label={label} checked={Boolean(v)} disabled={!canEdit} onChange={(x) => set(k, x)} />
          );
        }
        return (
          <Field key={k} label={label} hint={p.description}>
            {p.enum ? (
              <Select value={String(v ?? '')} disabled={!canEdit} onChange={(e) => set(k, e.target.value)}>
                {p.enum.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </Select>
            ) : p.type === 'integer' || p.type === 'number' ? (
              <Input
                type="number"
                min={p.minimum}
                max={p.maximum}
                value={v === undefined ? '' : String(v)}
                disabled={!canEdit}
                onChange={(e) => set(k, e.target.value === '' ? undefined : Number(e.target.value))}
              />
            ) : (
              <Input
                type={p.format === 'email' ? 'email' : 'text'}
                value={String(v ?? '')}
                disabled={!canEdit}
                onChange={(e) => set(k, e.target.value)}
              />
            )}
          </Field>
        );
      })}
      <div className="flex items-center gap-2 sm:col-span-2">
        <Button type="submit" disabled={!canEdit || save.isPending}>
          Enregistrer les réglages
        </Button>
        {save.isSuccess && <Badge color="green">Enregistré</Badge>}
      </div>
      <div className="sm:col-span-2">
        <ErrorBox error={save.error} />
      </div>
    </form>
  );
}
