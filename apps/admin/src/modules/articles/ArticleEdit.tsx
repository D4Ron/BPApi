import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { type Article, type Asset, api, fromLocalInput, toLocalInput } from '../../api.ts';
import { useMe } from '../../auth.tsx';
import {
  ArticleThumb,
  CharCount,
  FullView,
  MarkdownField,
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
import { Badge, Button, ErrorBox, Field, Input, Loading, Textarea } from '../../ui.tsx';

type Tr = { locale: string; title: string; slug?: string; excerpt: string | null; bodyMd: string | null };
type Form = {
  status: string;
  publishAt: string;
  unpublishAt: string;
  author: string;
  cover: Asset | null;
  translations: Tr[];
  placements: Placement[];
};

const emptyTr = (locale: string): Tr => ({ locale, title: '', excerpt: null, bodyMd: null });
const blank: Form = {
  status: 'draft',
  publishAt: '',
  unpublishAt: '',
  author: '',
  cover: null,
  translations: [emptyTr('fr')],
  placements: [],
};
const fromArticle = (a: Article): Form => ({
  status: a.status,
  publishAt: toLocalInput(a.publishAt),
  unpublishAt: toLocalInput(a.unpublishAt),
  author: a.author ?? '',
  cover: a.cover,
  translations: a.translations.map(({ bodyHtml: _h, ...t }) => t),
  placements: a.placements,
});

export function ArticleEditPage() {
  const { id } = useParams({ from: '/articles/$id' });
  const isNew = id === 'nouveau';
  const q = useQuery({
    queryKey: ['article', id],
    queryFn: () => api<Article>('GET', `/articles/${id}`),
    enabled: !isNew,
  });
  if (!isNew && q.isPending) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return <Editor key={id} id={isNew ? null : id} article={q.data ?? null} />;
}

function Editor({ id, article }: { id: string | null; article: Article | null }) {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState<Form>(article ? fromArticle(article) : blank);
  const [saved, setSaved] = useState<Form>(f);
  const [current, setCurrent] = useState(article);
  const [tab, setTab] = useState(
    f.translations.find((t) => t.locale === 'fr')?.locale ?? f.translations[0]?.locale ?? 'fr',
  );
  const { locales } = useSitesAndSections('articles', 'articles');

  const body = () => ({
    status: f.status,
    publishAt: fromLocalInput(f.publishAt),
    unpublishAt: fromLocalInput(f.unpublishAt),
    author: f.author || null,
    coverAssetId: f.cover?.id ?? null,
    translations: f.translations.map((t) => ({
      ...t,
      slug: t.slug || undefined,
      excerpt: t.excerpt || null,
      bodyMd: t.bodyMd || null,
    })),
    placements: editablePlacements(me, f.placements),
  });
  const done = (a: Article) => {
    qc.invalidateQueries({ queryKey: ['articles'] });
    qc.setQueryData(['article', a.id], a);
    setCurrent(a);
    const next = fromArticle(a);
    setSaved(next);
    if (!id) navigate({ to: '/articles/$id', params: { id: a.id } });
    else setF(next);
  };
  const save = useMutation({
    mutationFn: () => (id ? api<Article>('PUT', `/articles/${id}`, body()) : api<Article>('POST', '/articles', body())),
    onSuccess: done,
  });
  const moderate = useMutation({
    mutationFn: (decision: 'approve' | 'reject') => api<Article>('POST', `/articles/${id}/moderate`, { decision }),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: () => api('DELETE', `/articles/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['articles'] });
      navigate({ to: '/articles' });
    },
  });

  const tr = f.translations.find((t) => t.locale === tab);
  const setTr = (patch: Partial<Tr>) =>
    setF({ ...f, translations: f.translations.map((t) => (t.locale === tab ? { ...t, ...patch } : t)) });
  const md = useMarkdownHtml(tr?.bodyMd ?? '');
  const dirty = JSON.stringify(f) !== JSON.stringify(saved);
  const date = fromLocalInput(f.publishAt);
  const words = (tr?.bodyMd ?? '').trim().split(/\s+/).filter(Boolean).length;

  return (
    <>
      <SaveBar
        title={id ? "Modifier l'article" : 'Nouvel article'}
        onSave={() => save.mutate()}
        onDelete={id ? () => remove.mutate() : undefined}
        saving={save.isPending}
        deleting={remove.isPending}
        dirty={dirty}
        extra={
          current?.status === 'in_review' && (
            <>
              <Button variant="secondary" onClick={() => moderate.mutate('reject')} disabled={moderate.isPending}>
                Rejeter
              </Button>
              <Button variant="secondary" onClick={() => moderate.mutate('approve')} disabled={moderate.isPending}>
                Approuver et publier
              </Button>
            </>
          )
        }
      />
      <div className="mb-6 space-y-3">
        <ErrorBox error={save.error ?? remove.error ?? moderate.error} />
        {current?.source === 'ingest' && (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            Article reçu par l'API d'ingestion (identifiant externe <code>{current.externalId}</code>). S'il est modifié
            par le site d'origine, il repasse en relecture.
          </p>
        )}
        {(save.isSuccess || moderate.isSuccess) && !dirty && <Badge color="green">Enregistré</Badge>}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-6">
          <Step n={1} title="Rédaction" hint="Un onglet par langue ; les sites affichent la langue de leur visiteur.">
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
                fields={['title', 'excerpt', 'bodyMd']}
                onFill={setTr}
              />
            )}
            {tr && (
              <div className="space-y-4">
                <div>
                  <Field label="Titre">
                    <Input
                      required
                      maxLength={200}
                      placeholder="ex. Nouvelle agence à Kara"
                      className="text-base font-semibold"
                      value={tr.title}
                      onChange={(e) => setTr({ title: e.target.value })}
                    />
                  </Field>
                  <div className="mt-1 text-right">
                    <CharCount value={tr.title} max={90} />
                  </div>
                </div>
                <div>
                  <Field label="Chapeau" hint="Le résumé affiché sur la vignette, et en tête de l’article.">
                    <Textarea
                      rows={2}
                      className="min-h-0 font-sans"
                      value={tr.excerpt ?? ''}
                      onChange={(e) => setTr({ excerpt: e.target.value })}
                    />
                  </Field>
                  <div className="mt-1 text-right">
                    <CharCount value={tr.excerpt ?? ''} max={220} />
                  </div>
                </div>
                <MarkdownField
                  label="Article"
                  hint={`Utilisez la barre d’outils pour la mise en forme. ${words} mot${words > 1 ? 's' : ''}, environ ${Math.max(1, Math.round(words / 200))} min de lecture.`}
                  value={tr.bodyMd ?? ''}
                  onChange={(bodyMd) => setTr({ bodyMd })}
                  rows={16}
                />
                <details>
                  <summary className="cursor-pointer text-sm font-medium text-slate-500 hover:text-slate-800">
                    Options avancées
                  </summary>
                  <div className="mt-3">
                    <Field label="Adresse (slug)" hint="Unique par langue ; générée depuis le titre si vide.">
                      <Input value={tr.slug ?? ''} onChange={(e) => setTr({ slug: e.target.value })} />
                    </Field>
                  </div>
                </details>
              </div>
            )}
          </Step>

          <ImageCard
            title="2. Image de couverture (paysage conseillé)"
            image={f.cover}
            onChange={(cover) => setF({ ...f, cover })}
          />

          <PublicationFields title="3. Publication" value={f} onChange={(p) => setF({ ...f, ...p })}>
            <Field label="Auteur" hint="Affiché sous le titre (facultatif).">
              <Input value={f.author} onChange={(e) => setF({ ...f, author: e.target.value })} />
            </Field>
          </PublicationFields>

          <PlacementPicker
            title="4. Sites où le publier"
            value={f.placements}
            onChange={(placements) => setF({ ...f, placements })}
            sectionType="articles"
            moduleKey="articles"
            intro="Un article s'édite une fois et s'affiche dans chaque section cochée."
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
                render: () => (
                  <ArticleThumb
                    title={tr?.title ?? ''}
                    excerpt={tr?.excerpt ?? ''}
                    coverUrl={f.cover?.url ?? null}
                    date={date}
                  />
                ),
              },
              {
                key: 'full',
                label: 'Article',
                render: () => (
                  <FullView
                    title={tr?.title ?? ''}
                    lead={tr?.excerpt ?? ''}
                    imageUrl={f.cover?.url ?? null}
                    meta={[
                      new Date(date ?? Date.now()).toLocaleDateString('fr-FR', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      }),
                      f.author,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    html={md.html}
                    loading={md.loading}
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
