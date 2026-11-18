import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { type Asset, api, fromLocalInput, type Promotion, toLocalInput } from '../../api.ts';
import { useMe } from '../../auth.tsx';
import {
  editablePlacements,
  ImageCard,
  LocaleTabs,
  type Placement,
  PlacementPicker,
  PublicationFields,
  SaveBar,
  useSitesAndSections,
} from '../../content/shared.tsx';
import { Badge, Card, Checkbox, ErrorBox, Field, Input, Loading, Select, Textarea } from '../../ui.tsx';

type Tr = {
  locale: string;
  title: string;
  slug?: string;
  excerpt: string | null;
  bodyMd: string | null;
  ctaLabel: string | null;
  badge: string | null;
};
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
  placements: Placement[];
};

const emptyTr = (locale: string): Tr => ({
  locale,
  title: '',
  excerpt: null,
  bodyMd: null,
  ctaLabel: null,
  badge: null,
});
const blank: Form = {
  status: 'draft',
  kind: 'poster',
  publishAt: '',
  unpublishAt: '',
  featured: false,
  icon: '',
  ctaUrl: '',
  image: null,
  translations: [emptyTr('fr')],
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
  const { locales } = useSitesAndSections('promotions', 'promotions');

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
    placements: editablePlacements(me, f.placements),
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

  const tr = f.translations.find((t) => t.locale === tab);
  const setTr = (patch: Partial<Tr>) =>
    setF({ ...f, translations: f.translations.map((t) => (t.locale === tab ? { ...t, ...patch } : t)) });

  return (
    <>
      <SaveBar
        title={id ? 'Modifier la promotion' : 'Nouvelle promotion'}
        onSave={() => save.mutate()}
        onDelete={id ? () => remove.mutate() : undefined}
        saving={save.isPending}
        deleting={remove.isPending}
      />
      <div className="space-y-6">
        <ErrorBox error={save.error ?? remove.error} />
        {save.isSuccess && <Badge color="green">Enregistrée</Badge>}

        <div className="grid gap-6 lg:grid-cols-3">
          <Card title="Contenu" className="lg:col-span-2">
            <LocaleTabs
              items={f.translations}
              active={tab}
              setActive={setTab}
              locales={locales}
              onAdd={(l) => setF({ ...f, translations: [...f.translations, emptyTr(l)] })}
              onRemove={(l) => setF({ ...f, translations: f.translations.filter((t) => t.locale !== l) })}
            />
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

          <PublicationFields
            value={f}
            onChange={(p) => setF({ ...f, ...p })}
            unpublishHint="Les offres limitées expirent seules."
          >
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
          </PublicationFields>
        </div>

        <ImageCard title="Image" image={f.image} onChange={(image) => setF({ ...f, image })} />

        <PlacementPicker
          value={f.placements}
          onChange={(placements) => setF({ ...f, placements })}
          sectionType="promotions"
          moduleKey="promotions"
          intro="Une promotion s'édite une fois et s'affiche sur tous les sites cochés."
        />
      </div>
    </>
  );
}
