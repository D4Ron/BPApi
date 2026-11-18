import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { type Article, type Asset, api, fromLocalInput, toLocalInput } from '../../api.ts';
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
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Textarea } from '../../ui.tsx';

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
  const [current, setCurrent] = useState(article);
  const [tab, setTab] = useState(f.translations[0]?.locale ?? 'fr');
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
    if (!id) navigate({ to: '/articles/$id', params: { id: a.id } });
    else setF(fromArticle(a));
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

  return (
    <>
      <SaveBar
        title={id ? "Modifier l'article" : 'Nouvel article'}
        onSave={() => save.mutate()}
        onDelete={id ? () => remove.mutate() : undefined}
        saving={save.isPending}
        deleting={remove.isPending}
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
      <div className="space-y-6">
        <ErrorBox error={save.error ?? remove.error ?? moderate.error} />
        {current?.source === 'ingest' && (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            Article reçu par l'API d'ingestion (identifiant externe <code>{current.externalId}</code>). S'il est modifié
            par le site d'origine, il repasse en relecture.
          </p>
        )}
        {(save.isSuccess || moderate.isSuccess) && <Badge color="green">Enregistré</Badge>}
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
                <Field label="Slug" hint="Unique par langue ; généré depuis le titre si vide.">
                  <Input value={tr.slug ?? ''} onChange={(e) => setTr({ slug: e.target.value })} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Chapeau">
                    <Input value={tr.excerpt ?? ''} onChange={(e) => setTr({ excerpt: e.target.value })} />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Article (Markdown)" hint="Le HTML brut est ignoré ; le rendu est nettoyé côté serveur.">
                    <Textarea
                      className="min-h-72"
                      value={tr.bodyMd ?? ''}
                      onChange={(e) => setTr({ bodyMd: e.target.value })}
                    />
                  </Field>
                </div>
              </div>
            )}
          </Card>
          <PublicationFields value={f} onChange={(p) => setF({ ...f, ...p })}>
            <Field label="Auteur">
              <Input value={f.author} onChange={(e) => setF({ ...f, author: e.target.value })} />
            </Field>
          </PublicationFields>
        </div>
        <ImageCard title="Image de couverture" image={f.cover} onChange={(cover) => setF({ ...f, cover })} />
        <PlacementPicker
          value={f.placements}
          onChange={(placements) => setF({ ...f, placements })}
          sectionType="articles"
          moduleKey="articles"
          intro="Un article s'édite une fois et s'affiche dans chaque section cochée."
        />
      </div>
    </>
  );
}
