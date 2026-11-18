/**
 * Building blocks shared by the content editors (promotions, articles, tenders): language tabs,
 * publication window, file upload, and the multi-site placement picker.
 */
import { useMutation, useQueries, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { type Asset, api, type Me, type ModuleInfo, type Section, type Site, statusLabels } from '../api.ts';
import { useMe } from '../auth.tsx';
import { Badge, Button, Card, Checkbox, ErrorBox, Field, Input, Loading, Select } from '../ui.tsx';

export type Placement = { siteId: string; sectionId: string; position: number; pinned: boolean };

/** Placements outside an editor's sites are kept by the server; send only editable ones. */
export const editablePlacements = (me: Me, ps: Placement[]) =>
  ps.filter((p) => me.role === 'super_admin' || me.siteIds.includes(p.siteId));

export function useSitesAndSections(sectionType: Section['type'], moduleKey: string) {
  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  const modules = useQuery({ queryKey: ['modules'], queryFn: () => api<ModuleInfo[]>('GET', '/modules') });
  const sectionQs = useQueries({
    queries: (sites.data ?? []).map((s) => ({
      queryKey: ['sections', s.id],
      queryFn: () => api<Section[]>('GET', `/sites/${s.id}/sections`),
    })),
  });
  const moduleOn = new Set(
    modules.data
      ?.find((m) => m.key === moduleKey)
      ?.sites.filter((s) => s.enabled)
      .map((s) => s.siteId),
  );
  return {
    sites: sites.data ?? [],
    sections: sectionQs.flatMap((q) => q.data ?? []).filter((s) => s.type === sectionType),
    moduleOn,
    locales: [...new Set(['fr', ...(sites.data ?? []).flatMap((s) => s.locales)])],
  };
}

export function LocaleTabs<T extends { locale: string }>({
  items,
  active,
  setActive,
  locales,
  onAdd,
  onRemove,
}: {
  items: T[];
  active: string;
  setActive: (l: string) => void;
  locales: string[];
  onAdd: (locale: string) => void;
  onRemove: (locale: string) => void;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-1">
      {items.map((t) => (
        <Button
          key={t.locale}
          variant={t.locale === active ? 'primary' : 'secondary'}
          onClick={() => setActive(t.locale)}
        >
          {t.locale.toUpperCase()}
        </Button>
      ))}
      <Select
        className="ml-2 max-w-40"
        value=""
        aria-label="Ajouter une langue"
        onChange={(e) => {
          if (!e.target.value) return;
          onAdd(e.target.value);
          setActive(e.target.value);
        }}
      >
        <option value="">+ Langue</option>
        {locales
          .filter((l) => !items.some((t) => t.locale === l))
          .map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
      </Select>
      {items.length > 1 && (
        <Button
          variant="ghost"
          onClick={() => {
            onRemove(active);
            setActive(items.find((t) => t.locale !== active)!.locale);
          }}
        >
          Retirer {active}
        </Button>
      )}
    </div>
  );
}

export function PublicationFields({
  value,
  onChange,
  unpublishHint = 'Le contenu disparaît seul à cette date.',
  children,
}: {
  value: { status: string; publishAt: string; unpublishAt: string };
  onChange: (patch: Partial<{ status: string; publishAt: string; unpublishAt: string }>) => void;
  unpublishHint?: string;
  children?: ReactNode;
}) {
  return (
    <Card title="Publication">
      <div className="space-y-4">
        <Field label="Statut">
          <Select value={value.status} onChange={(e) => onChange({ status: e.target.value })}>
            {Object.entries(statusLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Publier à partir de" hint="Vide + « Publiée » = maintenant.">
          <Input
            type="datetime-local"
            value={value.publishAt}
            onChange={(e) => onChange({ publishAt: e.target.value })}
          />
        </Field>
        <Field label="Retirer le" hint={unpublishHint}>
          <Input
            type="datetime-local"
            value={value.unpublishAt}
            onChange={(e) => onChange({ unpublishAt: e.target.value })}
          />
        </Field>
        {children}
      </div>
    </Card>
  );
}

const ACCEPT = {
  image: 'image/jpeg,image/png,image/webp,image/avif,image/gif',
  document: 'application/pdf',
};

/** Uploads to /v1/admin/assets and reports the stored asset. */
export function UploadButton({ kind, onUploaded }: { kind: 'image' | 'document'; onUploaded: (a: Asset) => void }) {
  const upload = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return api<Asset>('POST', '/assets', fd);
    },
    onSuccess: onUploaded,
  });
  return (
    <div className="space-y-2 text-sm">
      <input
        type="file"
        accept={ACCEPT[kind]}
        onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])}
      />
      <p className="text-xs text-slate-500">
        {kind === 'image'
          ? 'JPEG, PNG, WebP, AVIF ou GIF. Réencodée en WebP/AVIF, métadonnées (EXIF, GPS) supprimées.'
          : 'PDF, 10 Mo maximum.'}
      </p>
      {upload.isPending && <Loading />}
      <ErrorBox error={upload.error} />
    </div>
  );
}

export function ImageCard({
  title,
  image,
  onChange,
}: {
  title: string;
  image: Asset | null;
  onChange: (a: Asset | null) => void;
}) {
  return (
    <Card title={title}>
      <div className="flex flex-wrap items-start gap-4">
        {image?.url ? (
          <img src={image.url} alt="" className="max-h-56 rounded border border-slate-200" />
        ) : (
          <div className="flex h-32 w-48 items-center justify-center rounded bg-slate-100 text-sm text-slate-500">
            Aucune image
          </div>
        )}
        <div className="space-y-2">
          <UploadButton kind="image" onUploaded={onChange} />
          {image && (
            <Button variant="ghost" onClick={() => onChange(null)}>
              Retirer l'image
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

export function PlacementPicker({
  value,
  onChange,
  sectionType,
  moduleKey,
  intro,
}: {
  value: Placement[];
  onChange: (ps: Placement[]) => void;
  sectionType: Section['type'];
  moduleKey: string;
  intro: string;
}) {
  const me = useMe();
  const { sites, sections, moduleOn } = useSitesAndSections(sectionType, moduleKey);
  const placed = (sectionId: string) => value.find((p) => p.sectionId === sectionId);
  const set = (sec: Section, on: boolean, patch: Partial<Placement> = {}) => {
    const rest = value.filter((p) => p.sectionId !== sec.id);
    const cur = placed(sec.id) ?? { siteId: sec.siteId, sectionId: sec.id, position: 0, pinned: false };
    onChange(on ? [...rest, { ...cur, ...patch }] : rest);
  };
  return (
    <Card title="Sites et sections">
      <p className="mb-3 text-sm text-slate-500">{intro}</p>
      <div className="grid gap-4 md:grid-cols-2">
        {sites.map((site) => {
          const secs = sections.filter((s) => s.siteId === site.id);
          const editable = me.role === 'super_admin' || me.siteIds.includes(site.id);
          return (
            <div key={site.id} className="rounded-md border border-slate-200 p-3">
              <p className="mb-2 font-medium">
                {site.name} {!moduleOn.has(site.id) && <Badge color="amber">module inactif</Badge>}
              </p>
              {secs.length === 0 && <p className="text-xs text-slate-500">Aucune section « {sectionType} ».</p>}
              {secs.map((sec) => {
                const p = placed(sec.id);
                return (
                  <div key={sec.id} className="flex flex-wrap items-center gap-3 py-1 text-sm">
                    <Checkbox
                      label={sec.titles.fr ?? sec.slug}
                      checked={!!p}
                      disabled={!editable || !moduleOn.has(site.id)}
                      onChange={(v) => set(sec, v)}
                    />
                    {p && (
                      <>
                        <label className="flex items-center gap-1 text-xs">
                          ordre
                          <Input
                            className="w-16 py-1"
                            type="number"
                            min={0}
                            value={p.position}
                            disabled={!editable}
                            onChange={(e) => set(sec, true, { position: Number(e.target.value) || 0 })}
                          />
                        </label>
                        <Checkbox
                          label="épinglé"
                          checked={p.pinned}
                          disabled={!editable}
                          onChange={(v) => set(sec, true, { pinned: v })}
                        />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function SaveBar({
  title,
  onSave,
  onDelete,
  saving,
  deleting,
  extra,
}: {
  title: string;
  onSave: () => void;
  onDelete?: (() => void) | undefined;
  saving: boolean;
  deleting?: boolean;
  extra?: ReactNode;
}) {
  return (
    <div className="sticky top-16 z-10 -mx-4 mb-7 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 bg-surface/85 px-4 py-4 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10 animate-fade-up">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
      <div className="flex gap-2">
        {extra}
        {onDelete && (
          <Button variant="danger" onClick={() => confirm('Supprimer ce contenu ?') && onDelete()} disabled={deleting}>
            Supprimer
          </Button>
        )}
        <Button onClick={onSave} disabled={saving}>
          Enregistrer
        </Button>
      </div>
    </div>
  );
}
