import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import {
  type Asset,
  api,
  fromLocalInput,
  type ModuleInfo,
  type Promotion,
  type Section,
  type Site,
  statusLabels,
  toLocalInput,
} from '../../api.ts';
import { useMe } from '../../auth.tsx';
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
  Textarea,
} from '../../ui.tsx';

type Tr = {
  locale: string;
  title: string;
  slug?: string;
  excerpt: string | null;
  bodyMd: string | null;
  ctaLabel: string | null;
  badge: string | null;
};
type Pl = { siteId: string; sectionId: string; position: number; pinned: boolean };
type Form = {
  status: string;
  kind: 'poster' | 'card';
  publishAt: string;
  unpublishAt: string;
  featured: boolean;
  icon: string;
  ctaUrl: string;
  image: Asset | null;
  translations: Tr[];
  placements: Pl[];
};

const blank: Form = {
  status: 'draft',
  kind: 'poster',
  publishAt: '',
  unpublishAt: '',
  featured: false,
  icon: '',
  ctaUrl: '',
  image: null,
  translations: [{ locale: 'fr', title: '', excerpt: null, bodyMd: null, ctaLabel: null, badge: null }],
  placements: [],
};

const fromPromotion = (p: Promotion): Form => ({
  status: p.status,
  kind: p.kind,
  publishAt: toLocalInput(p.publishAt),
  unpublishAt: toLocalInput(p.unpublishAt),
  featured: p.featured,
  icon: p.icon ?? '',
  ctaUrl: p.ctaUrl ?? '',
  image: p.image,
  translations: p.translations.map(({ bodyHtml: _h, ...t }) => t),
  placements: p.placements,
});

export function PromotionEditPage() {
  const { id } = useParams({ from: '/promotions/$id' });
  const isNew = id === 'nouvelle';
  const promo = useQuery({
    queryKey: ['promotion', id],
    queryFn: () => api<Promotion>('GET', `/promotions/${id}`),
    enabled: !isNew,
  });
  if (!isNew && promo.isPending) return <Loading />;
  if (promo.error) return <ErrorBox error={promo.error} />;
  return <Editor key={id} id={isNew ? null : id} initial={promo.data ? fromPromotion(promo.data) : blank} />;
}

function Editor({ id, initial }: { id: string | null; initial: Form }) {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState<Form>(initial);
  const [tab, setTab] = useState(initial.translations[0]?.locale ?? 'fr');

  const sites = useQuery({ queryKey: ['sites'], queryFn: () => api<Site[]>('GET', '/sites') });
  const modules = useQuery({ queryKey: ['modules'], queryFn: () => api<ModuleInfo[]>('GET', '/modules') });
  const promoOn = new Set(
    modules.data
      ?.find((m) => m.key === 'promotions')
      ?.sites.filter((s) => s.enabled)
      .map((s) => s.siteId),
  );
  const sectionQs = useQueries({
    queries: (sites.data ?? []).map((s) => ({
      queryKey: ['sections', s.id],
      queryFn: () => api<Section[]>('GET', `/sites/${s.id}/sections`),
    })),
  });
  const sections = sectionQs.flatMap((q) => q.data ?? []).filter((s) => s.type === 'promotions');
  const locales = [...new Set(['fr', ...(sites.data ?? []).flatMap((s) => s.locales)])];

  const body = () => ({
    status: f.status,
    kind: f.kind,
    publishAt: fromLocalInput(f.publishAt),
    unpublishAt: fromLocalInput(f.unpublishAt),
    featured: f.featured,
    icon: f.icon || null,
    ctaUrl: f.ctaUrl || null,
    imageAssetId: f.image?.id ?? null,
    translations: f.translations.map((t) => ({
      ...t,
      slug: t.slug || undefined,
      excerpt: t.excerpt || null,
      bodyMd: t.bodyMd || null,
      ctaLabel: t.ctaLabel || null,
      badge: t.badge || null,
    })),
    // Placements outside an editor's sites are kept by the server; send only editable ones.
    placements: f.placements.filter((p) => me.role === 'super_admin' || me.siteIds.includes(p.siteId)),
  });

  const save = useMutation({
    mutationFn: () =>
      id ? api<Promotion>('PUT', `/promotions/${id}`, body()) : api<Promotion>('POST', '/promotions', body()),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['promotions'] });
      qc.setQueryData(['promotion', p.id], p);
      if (!id) navigate({ to: '/promotions/$id', params: { id: p.id } });
      else setF(fromPromotion(p));
    },
  });
  const remove = useMutation({
    mutationFn: () => api('DELETE', `/promotions/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['promotions'] });
      navigate({ to: '/promotions' });
    },
  });
  const upload = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return api<Asset>('POST', '/assets', fd);
    },
    onSuccess: (a) => setF((x) => ({ ...x, image: a })),
  });

  const tr = f.translations.find((t) => t.locale === tab);
  const setTr = (patch: Partial<Tr>) =>
    setF({ ...f, translations: f.translations.map((t) => (t.locale === tab ? { ...t, ...patch } : t)) });
  const placed = (sectionId: string) => f.placements.find((p) => p.sectionId === sectionId);
  const setPlacement = (sec: Section, on: boolean, patch: Partial<Pl> = {}) => {
    const rest = f.placements.filter((p) => p.sectionId !== sec.id);
    const cur = placed(sec.id) ?? { siteId: sec.siteId, sectionId: sec.id, position: 0, pinned: false };
    setF({ ...f, placements: on ? [...rest, { ...cur, ...patch }] : rest });
  };

  return (
    <>
      <PageTitle
        actions={
          <>
            {id && (
              <Button
                variant="danger"
                onClick={() => confirm('Supprimer cette promotion ?') && remove.mutate()}
                disabled={remove.isPending}
              >
                Supprimer
              </Button>
            )}
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              Enregistrer
            </Button>
          </>
        }
      >
        {id ? 'Modifier la promotion' : 'Nouvelle promotion'}
      </PageTitle>
      <div className="space-y-6">
        <ErrorBox error={save.error ?? remove.error} />
        {save.isSuccess && <Badge color="green">Enregistrée</Badge>}

        <div className="grid gap-6 lg:grid-cols-3">
          <Card title="Contenu" className="lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-center gap-1">
              {f.translations.map((t) => (
                <Button
                  key={t.locale}
                  variant={t.locale === tab ? 'primary' : 'secondary'}
                  onClick={() => setTab(t.locale)}
                >
                  {t.locale.toUpperCase()}
                </Button>
              ))}
              <Select
                className="ml-2 max-w-40"
                value=""
                onChange={(e) => {
                  const l = e.target.value;
                  if (!l) return;
                  setF({
                    ...f,
                    translations: [
                      ...f.translations,
                      { locale: l, title: '', excerpt: null, bodyMd: null, ctaLabel: null, badge: null },
                    ],
                  });
                  setTab(l);
                }}
              >
                <option value="">+ Langue</option>
                {locales
                  .filter((l) => !f.translations.some((t) => t.locale === l))
                  .map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
              </Select>
              {f.translations.length > 1 && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    const next = f.translations.filter((t) => t.locale !== tab);
                    setF({ ...f, translations: next });
                    setTab(next[0]!.locale);
                  }}
                >
                  Retirer {tab}
                </Button>
              )}
            </div>
            {tr && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Titre">
                  <Input required value={tr.title} onChange={(e) => setTr({ title: e.target.value })} />
                </Field>
                <Field label="Slug" hint="Généré depuis le titre si vide.">
                  <Input value={tr.slug ?? ''} onChange={(e) => setTr({ slug: e.target.value })} />
                </Field>
                <Field label="Badge" hint="ex. Offre limitée">
                  <Input value={tr.badge ?? ''} onChange={(e) => setTr({ badge: e.target.value })} />
                </Field>
                <Field label="Libellé du bouton">
                  <Input value={tr.ctaLabel ?? ''} onChange={(e) => setTr({ ctaLabel: e.target.value })} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Accroche">
                    <Input value={tr.excerpt ?? ''} onChange={(e) => setTr({ excerpt: e.target.value })} />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Texte (Markdown)" hint="Le HTML brut est ignoré ; le rendu est nettoyé côté serveur.">
                    <Textarea value={tr.bodyMd ?? ''} onChange={(e) => setTr({ bodyMd: e.target.value })} />
                  </Field>
                </div>
              </div>
            )}
          </Card>

          <Card title="Publication">
            <div className="space-y-4">
              <Field label="Statut">
                <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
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
                  value={f.publishAt}
                  onChange={(e) => setF({ ...f, publishAt: e.target.value })}
                />
              </Field>
              <Field label="Retirer le" hint="Les offres limitées expirent seules.">
                <Input
                  type="datetime-local"
                  value={f.unpublishAt}
                  onChange={(e) => setF({ ...f, unpublishAt: e.target.value })}
                />
              </Field>
              <Field label="Type">
                <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'poster' | 'card' })}>
                  <option value="poster">Affiche (image)</option>
                  <option value="card">Carte (icône + texte)</option>
                </Select>
              </Field>
              {f.kind === 'card' && (
                <Field label="Icône" hint="ex. gift, users-plus, tag">
                  <Input value={f.icon} onChange={(e) => setF({ ...f, icon: e.target.value })} />
                </Field>
              )}
              <Field label="Lien du bouton" hint="https://… ou /chemin">
                <Input value={f.ctaUrl} onChange={(e) => setF({ ...f, ctaUrl: e.target.value })} />
              </Field>
              <Checkbox label="Mettre en avant" checked={f.featured} onChange={(v) => setF({ ...f, featured: v })} />
            </div>
          </Card>
        </div>

        <Card title="Image">
          <div className="flex flex-wrap items-start gap-4">
            {f.image?.url ? (
              <img src={f.image.url} alt="" className="max-h-56 rounded border border-slate-200" />
            ) : (
              <div className="flex h-32 w-48 items-center justify-center rounded bg-slate-100 text-sm text-slate-500">
                Aucune image
              </div>
            )}
            <div className="space-y-2 text-sm">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])}
              />
              <p className="text-xs text-slate-500">
                JPEG, PNG, WebP, AVIF ou GIF. Réencodée en WebP/AVIF, métadonnées (EXIF, GPS) supprimées.
              </p>
              {upload.isPending && <Loading />}
              {f.image && (
                <Button variant="ghost" onClick={() => setF({ ...f, image: null })}>
                  Retirer l'image
                </Button>
              )}
              <ErrorBox error={upload.error} />
            </div>
          </div>
        </Card>

        <Card title="Sites et sections">
          <p className="mb-3 text-sm text-slate-500">
            Une promotion s'édite une fois et s'affiche sur tous les sites cochés.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {sites.data?.map((site) => {
              const secs = sections.filter((s) => s.siteId === site.id);
              const editable = me.role === 'super_admin' || me.siteIds.includes(site.id);
              return (
                <div key={site.id} className="rounded-md border border-slate-200 p-3">
                  <p className="mb-2 font-medium">
                    {site.name} {!promoOn.has(site.id) && <Badge color="amber">module inactif</Badge>}
                  </p>
                  {secs.length === 0 && <p className="text-xs text-slate-500">Aucune section « promotions ».</p>}
                  {secs.map((sec) => {
                    const p = placed(sec.id);
                    return (
                      <div key={sec.id} className="flex flex-wrap items-center gap-3 py-1 text-sm">
                        <Checkbox
                          label={sec.titles.fr ?? sec.slug}
                          checked={!!p}
                          disabled={!editable || !promoOn.has(site.id)}
                          onChange={(v) => setPlacement(sec, v)}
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
                                onChange={(e) => setPlacement(sec, true, { position: Number(e.target.value) || 0 })}
                              />
                            </label>
                            <Checkbox
                              label="épinglée"
                              checked={p.pinned}
                              disabled={!editable}
                              onChange={(v) => setPlacement(sec, true, { pinned: v })}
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
      </div>
    </>
  );
}
