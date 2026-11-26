import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { Image as ImageIcon, LayoutTemplate } from 'lucide-react';
import { useState } from 'react';
import { type Asset, api, fromLocalInput, type Promotion, toLocalInput } from '../../api.ts';
import { useMe } from '../../auth.tsx';
import {
  CARD_ICONS,
  CharCount,
  FullView,
  MarkdownField,
  OfferCardThumb,
  PosterThumb,
  PosterViewer,
  PreviewPanel,
  useMarkdownHtml,
} from '../../content/preview.tsx';
import {
  editablePlacements,
  ImageCard,
  LocaleTabs,
  type Placement,
  PlacementPicker,
  PublicationFields,
  SaveBar,
  Step,
  useSitesAndSections,
} from '../../content/shared.tsx';
import { TranslateButton } from '../../content/translate.tsx';
import { Badge, Checkbox, cx, ErrorBox, Field, Input, Loading, Textarea } from '../../ui.tsx';

type Tr = {
  locale: string;
  title: string;
  slug?: string;
  excerpt: string | null;
  bodyMd: string | null;
  ctaLabel: string | null;
  badge: string | null;
  /** This language's own poster (its text is part of the image); null = the main image. */
  image?: Asset | null;
  imageAssetId?: string | null;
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
  image: null,
});
const blank: Form = {
  status: 'draft',
  kind: 'poster',
  publishAt: '',
  unpublishAt: '',
  featured: false,
  icon: 'lightbulb',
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

const KINDS = [
  {
    value: 'poster' as const,
    icon: ImageIcon,
    title: 'Affiche',
    text: 'Une image (format portrait), agrandie au clic. Idéal pour les visuels ZenCard.',
  },
  {
    value: 'card' as const,
    icon: LayoutTemplate,
    title: 'Carte texte',
    text: 'Une icône, un titre, une accroche et un lien. Idéal pour une formation ou un programme.',
  },
];

function Editor({ id, initial }: { id: string | null; initial: Form }) {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState<Form>(initial);
  const [saved, setSaved] = useState(initial);
  const [tab, setTab] = useState(
    initial.translations.find((t) => t.locale === 'fr')?.locale ?? initial.translations[0]?.locale ?? 'fr',
  );
  const { locales } = useSitesAndSections('promotions', 'promotions');

  const body = () => ({
    status: f.status,
    kind: f.kind,
    publishAt: fromLocalInput(f.publishAt),
    unpublishAt: fromLocalInput(f.unpublishAt),
    featured: f.featured,
    icon: f.kind === 'card' ? f.icon || null : null,
    ctaUrl: f.ctaUrl || null,
    imageAssetId: f.image?.id ?? null,
    translations: f.translations.map(({ image, ...t }) => ({
      ...t,
      imageAssetId: image?.id ?? null,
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
      const next = fromPromotion(p);
      setSaved(next);
      if (!id) navigate({ to: '/promotions/$id', params: { id: p.id } });
      else setF(next);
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
  const md = useMarkdownHtml(tr?.bodyMd ?? '');
  const dirty = JSON.stringify(f) !== JSON.stringify(saved);
  const isPoster = f.kind === 'poster';

  return (
    <>
      <SaveBar
        title={id ? 'Modifier la promotion' : 'Nouvelle promotion'}
        onSave={() => save.mutate()}
        onDelete={id ? () => remove.mutate() : undefined}
        saving={save.isPending}
        deleting={remove.isPending}
        dirty={dirty}
      />
      <div className="mb-6 space-y-3">
        <ErrorBox error={save.error ?? remove.error} />
        {save.isSuccess && !dirty && <Badge color="green">Enregistrée</Badge>}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-6">
          <Step n={1} title="Type d’offre">
            <div className="grid gap-3 sm:grid-cols-2">
              {KINDS.map((k) => (
                <button
                  key={k.value}
                  type="button"
                  aria-pressed={f.kind === k.value}
                  onClick={() => setF({ ...f, kind: k.value })}
                  className={cx(
                    'flex gap-3 rounded-2xl border p-4 text-left transition',
                    f.kind === k.value
                      ? 'border-brand-400 bg-brand-50/60 ring-2 ring-brand-100'
                      : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50',
                  )}
                >
                  <k.icon
                    className={cx('mt-0.5 size-6 shrink-0', f.kind === k.value ? 'text-brand-600' : 'text-slate-400')}
                    aria-hidden
                  />
                  <span>
                    <b className="block text-slate-900">{k.title}</b>
                    <span className="text-sm text-slate-500">{k.text}</span>
                  </span>
                </button>
              ))}
            </div>
            {!isPoster && (
              <div className="mt-5">
                <p className="mb-2 text-sm font-medium text-slate-700">Icône de la carte</p>
                <div className="flex flex-wrap gap-2">
                  {CARD_ICONS.map(([name, Icon, label]) => (
                    <button
                      key={name}
                      type="button"
                      title={label}
                      aria-pressed={f.icon === name}
                      onClick={() => setF({ ...f, icon: name })}
                      className={cx(
                        'flex flex-col items-center gap-1 rounded-xl border px-3 py-2 text-xs transition',
                        f.icon === name
                          ? 'border-brand-400 bg-brand-50 text-brand-700'
                          : 'border-slate-200 text-slate-500 hover:bg-slate-50',
                      )}
                    >
                      <Icon className="size-5" aria-hidden />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Step>

          <Step n={2} title="Contenu" hint="Un onglet par langue ; les sites affichent la langue de leur visiteur.">
            <LocaleTabs
              items={f.translations}
              active={tab}
              setActive={setTab}
              locales={locales}
              onAdd={(l) => setF({ ...f, translations: [...f.translations, emptyTr(l)] })}
              onRemove={(l) => setF({ ...f, translations: f.translations.filter((t) => t.locale !== l) })}
            />
            {tr && (
              <TranslateButton
                items={f.translations}
                target={tab}
                fields={['title', 'badge', 'ctaLabel', 'excerpt', 'bodyMd']}
                onFill={setTr}
              />
            )}
            {tr && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Field label="Titre">
                    <Input
                      required
                      maxLength={200}
                      placeholder={isPoster ? 'ex. ZenCard — Offre spéciale' : 'ex. Formation gratuite Excel RH'}
                      value={tr.title}
                      onChange={(e) => setTr({ title: e.target.value })}
                    />
                  </Field>
                  <div className="mt-1 text-right">
                    <CharCount value={tr.title} max={80} />
                  </div>
                </div>
                <Field label="Étiquette" hint="Petit badge sur l’image ou la carte.">
                  <Input
                    placeholder={isPoster ? 'ZenCard' : 'Bon plan'}
                    value={tr.badge ?? ''}
                    onChange={(e) => setTr({ badge: e.target.value })}
                  />
                </Field>
                <Field label="Texte du lien" hint="Vide = « Voir le détail ».">
                  <Input value={tr.ctaLabel ?? ''} onChange={(e) => setTr({ ctaLabel: e.target.value })} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Accroche" hint="Une ou deux phrases, affichées sur la carte.">
                    <Textarea
                      rows={2}
                      className="min-h-0 font-sans"
                      value={tr.excerpt ?? ''}
                      onChange={(e) => setTr({ excerpt: e.target.value })}
                    />
                  </Field>
                  <div className="mt-1 text-right">
                    <CharCount value={tr.excerpt ?? ''} max={200} />
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <MarkdownField
                    label="Texte détaillé (facultatif)"
                    hint="Utilisez la barre d’outils pour le gras, les titres, les listes et les liens."
                    value={tr.bodyMd ?? ''}
                    onChange={(bodyMd) => setTr({ bodyMd })}
                    rows={6}
                  />
                </div>
                <details className="sm:col-span-2">
                  <summary className="cursor-pointer text-sm font-medium text-slate-500 hover:text-slate-800">
                    Options avancées
                  </summary>
                  <div className="mt-3">
                    <Field label="Adresse (slug)" hint="Générée depuis le titre si vide.">
                      <Input value={tr.slug ?? ''} onChange={(e) => setTr({ slug: e.target.value })} />
                    </Field>
                  </div>
                </details>
              </div>
            )}
          </Step>

          <ImageCard
            title={
              isPoster
                ? '3. Affiche (image portrait 3:4 conseillée), pour toutes les langues'
                : '3. Image (facultative)'
            }
            image={f.image}
            onChange={(image) => setF({ ...f, image })}
          />
          {isPoster && f.translations.length > 1 && tr && (
            <ImageCard
              title={`Affiche en ${tab.toUpperCase()} (facultative) : remplace l’affiche principale pour cette langue`}
              image={tr.image ?? null}
              onChange={(image) => setTr({ image })}
            />
          )}

          <PublicationFields
            value={f}
            onChange={(p) => setF({ ...f, ...p })}
            title="4. Publication"
            unpublishHint="Les offres limitées disparaissent seules à cette date."
          >
            <Field label="Lien" hint="Page ouverte par « Voir le détail » : https://… ou /chemin du site.">
              <Input placeholder="https://" value={f.ctaUrl} onChange={(e) => setF({ ...f, ctaUrl: e.target.value })} />
            </Field>
            <Checkbox
              label="Mettre en avant (en tête de liste)"
              checked={f.featured}
              onChange={(v) => setF({ ...f, featured: v })}
            />
          </PublicationFields>

          <PlacementPicker
            value={f.placements}
            onChange={(placements) => setF({ ...f, placements })}
            sectionType="promotions"
            moduleKey="promotions"
            title="5. Sites où l’afficher"
            intro="Une promotion s'édite une fois et s'affiche sur tous les sites cochés."
          />
        </div>

        <div className="xl:sticky xl:top-36 xl:self-start">
          <PreviewPanel
            siteIds={f.placements.map((p) => p.siteId)}
            note="Aperçu indicatif : chaque site garde ses polices et sa mise en page."
            tabs={[
              {
                key: 'thumb',
                label: 'Vignette',
                render: () =>
                  isPoster ? (
                    <PosterThumb
                      title={tr?.title ?? ''}
                      imageUrl={(tr?.image ?? f.image)?.url ?? null}
                      badge={tr?.badge || 'ZenCard'}
                    />
                  ) : (
                    <OfferCardThumb
                      title={tr?.title ?? ''}
                      text={tr?.excerpt ?? ''}
                      badge={tr?.badge || 'Bon plan'}
                      icon={f.icon}
                      imageUrl={(tr?.image ?? f.image)?.url ?? null}
                      linkLabel={tr?.ctaLabel ?? ''}
                      hasLink={Boolean(f.ctaUrl)}
                    />
                  ),
              },
              {
                key: 'full',
                label: isPoster ? 'Agrandie' : 'Détail',
                render: () =>
                  isPoster ? (
                    <PosterViewer title={tr?.title ?? ''} imageUrl={(tr?.image ?? f.image)?.url ?? null} />
                  ) : (
                    <FullView
                      title={tr?.title ?? ''}
                      lead={tr?.excerpt ?? ''}
                      imageUrl={(tr?.image ?? f.image)?.url ?? null}
                      imagePlaceholder={false}
                      meta={tr?.badge || undefined}
                      html={md.html}
                      loading={md.loading}
                      cta={f.ctaUrl ? { label: tr?.ctaLabel ?? '', url: f.ctaUrl } : null}
                    />
                  ),
              },
            ]}
          />
        </div>
      </div>
    </>
  );
}
