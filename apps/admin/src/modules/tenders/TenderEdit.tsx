import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { type Asset, api, fromLocalInput, phaseLabels, type Tender, toLocalInput } from '../../api.ts';
import { useMe } from '../../auth.tsx';
import {
  editablePlacements,
  LocaleTabs,
  type Placement,
  PlacementPicker,
  PublicationFields,
  SaveBar,
  UploadButton,
  useSitesAndSections,
} from '../../content/shared.tsx';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Select, Textarea } from '../../ui.tsx';

type Tr = {
  locale: string;
  title: string;
  slug?: string;
  excerpt: string | null;
  bodyMd: string | null;
  submissionInstructions: string | null;
};
type Form = {
  status: string;
  publishAt: string;
  unpublishAt: string;
  ownerSiteId: string;
  reference: string;
  location: string;
  deadline: string;
  phase: string;
  documents: Asset[];
  submissionEmail: string;
  submissionUrl: string;
  translations: Tr[];
  placements: Placement[];
};

const emptyTr = (locale: string): Tr => ({
  locale,
  title: '',
  excerpt: null,
  bodyMd: null,
  submissionInstructions: null,
});
const fromTender = (t: Tender): Form => ({
  status: t.status,
  publishAt: toLocalInput(t.publishAt),
  unpublishAt: toLocalInput(t.unpublishAt),
  ownerSiteId: t.ownerSiteId,
  reference: t.reference,
  location: t.location ?? '',
  deadline: toLocalInput(t.deadline),
  phase: t.phase,
  documents: t.documents,
  submissionEmail: t.submissionEmail ?? '',
  submissionUrl: t.submissionUrl ?? '',
  translations: t.translations.map(({ bodyHtml: _h, ...x }) => x),
  placements: t.placements,
});

export function TenderEditPage() {
  const { id } = useParams({ from: '/tenders/$id' });
  const isNew = id === 'nouveau';
  const q = useQuery({
    queryKey: ['tender', id],
    queryFn: () => api<Tender>('GET', `/tenders/${id}`),
    enabled: !isNew,
  });
  if (!isNew && q.isPending) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return <Editor key={id} id={isNew ? null : id} tender={q.data ?? null} />;
}

function Editor({ id, tender }: { id: string | null; tender: Tender | null }) {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { sites, locales } = useSitesAndSections('tenders', 'tenders');
  const [f, setF] = useState<Form>(
    tender
      ? fromTender(tender)
      : {
          status: 'draft',
          publishAt: '',
          unpublishAt: '',
          ownerSiteId: me.role === 'super_admin' ? '' : (me.siteIds[0] ?? ''),
          reference: '',
          location: '',
          deadline: '',
          phase: 'open',
          documents: [],
          submissionEmail: '',
          submissionUrl: '',
          translations: [emptyTr('fr')],
          placements: [],
        },
  );
  const [current, setCurrent] = useState(tender);
  const [tab, setTab] = useState(f.translations[0]?.locale ?? 'fr');

  const body = () => ({
    status: f.status,
    publishAt: fromLocalInput(f.publishAt),
    unpublishAt: fromLocalInput(f.unpublishAt),
    ownerSiteId: f.ownerSiteId,
    reference: f.reference,
    location: f.location || null,
    deadline: fromLocalInput(f.deadline),
    phase: f.phase,
    documentAssetIds: f.documents.map((d) => d.id),
    submissionEmail: f.submissionEmail || null,
    submissionUrl: f.submissionUrl || null,
    translations: f.translations.map((t) => ({
      ...t,
      slug: t.slug || undefined,
      excerpt: t.excerpt || null,
      bodyMd: t.bodyMd || null,
      submissionInstructions: t.submissionInstructions || null,
    })),
    placements: editablePlacements(me, f.placements),
  });
  const save = useMutation({
    mutationFn: () => (id ? api<Tender>('PUT', `/tenders/${id}`, body()) : api<Tender>('POST', '/tenders', body())),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ['tenders'] });
      qc.setQueryData(['tender', t.id], t);
      setCurrent(t);
      if (!id) navigate({ to: '/tenders/$id', params: { id: t.id } });
      else setF(fromTender(t));
    },
  });
  const remove = useMutation({
    mutationFn: () => api('DELETE', `/tenders/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tenders'] });
      navigate({ to: '/tenders' });
    },
  });

  const tr = f.translations.find((t) => t.locale === tab);
  const setTr = (patch: Partial<Tr>) =>
    setF({ ...f, translations: f.translations.map((t) => (t.locale === tab ? { ...t, ...patch } : t)) });
  const ownerChoices = sites.filter((s) => me.role === 'super_admin' || me.siteIds.includes(s.id));

  return (
    <>
      <SaveBar
        title={id ? `Appel d'offres ${current?.reference ?? ''}` : "Nouvel appel d'offres"}
        onSave={() => save.mutate()}
        onDelete={id ? () => remove.mutate() : undefined}
        saving={save.isPending}
        deleting={remove.isPending}
      />
      <div className="space-y-6">
        <ErrorBox error={save.error ?? remove.error} />
        {save.isSuccess && <Badge color="green">Enregistré</Badge>}
        {current && current.effectivePhase !== current.phase && (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            Date limite dépassée : affiché « {phaseLabels[current.effectivePhase]} » sur les sites.
          </p>
        )}
        <div className="grid gap-6 lg:grid-cols-3">
          <Card title="Appel d'offres" className="lg:col-span-2">
            <div className="mb-4 grid gap-4 sm:grid-cols-2">
              <Field label="Référence" hint="Unique, ex. AO-2026-014">
                <Input required value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
              </Field>
              <Field label="Émetteur" hint="La société qui lance l'appel d'offres.">
                <Select value={f.ownerSiteId} onChange={(e) => setF({ ...f, ownerSiteId: e.target.value })}>
                  <option value="">Choisir…</option>
                  {ownerChoices.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Lieu">
                <Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
              </Field>
              <Field label="Date limite" hint="Vide = sans date limite (« Ouvert »).">
                <Input
                  type="datetime-local"
                  value={f.deadline}
                  onChange={(e) => setF({ ...f, deadline: e.target.value })}
                />
              </Field>
              <Field label="Phase" hint="« Ouvert » passe seul à « En évaluation » à la date limite.">
                <Select value={f.phase} onChange={(e) => setF({ ...f, phase: e.target.value })}>
                  {Object.entries(phaseLabels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <LocaleTabs
              items={f.translations}
              active={tab}
              setActive={setTab}
              locales={locales}
              onAdd={(l) => setF({ ...f, translations: [...f.translations, emptyTr(l)] })}
              onRemove={(l) => setF({ ...f, translations: f.translations.filter((t) => t.locale !== l) })}
            />
            {tr && (
              <div className="grid gap-4">
                <Field label="Intitulé">
                  <Input required value={tr.title} onChange={(e) => setTr({ title: e.target.value })} />
                </Field>
                <Field label="Résumé">
                  <Input value={tr.excerpt ?? ''} onChange={(e) => setTr({ excerpt: e.target.value })} />
                </Field>
                <Field label="Description (Markdown)">
                  <Textarea
                    className="min-h-56"
                    value={tr.bodyMd ?? ''}
                    onChange={(e) => setTr({ bodyMd: e.target.value })}
                  />
                </Field>
                <Field label="Consignes de réponse" hint="Affichées tant que la réponse en ligne n'est pas activée.">
                  <Textarea
                    value={tr.submissionInstructions ?? ''}
                    onChange={(e) => setTr({ submissionInstructions: e.target.value })}
                  />
                </Field>
              </div>
            )}
          </Card>
          <PublicationFields value={f} onChange={(p) => setF({ ...f, ...p })}>
            <Field label="E-mail de réponse" hint="Sinon, celui défini dans les réglages du module.">
              <Input
                type="email"
                value={f.submissionEmail}
                onChange={(e) => setF({ ...f, submissionEmail: e.target.value })}
              />
            </Field>
            <Field label="Lien de réponse">
              <Input value={f.submissionUrl} onChange={(e) => setF({ ...f, submissionUrl: e.target.value })} />
            </Field>
          </PublicationFields>
        </div>
        <Card title="Documents (publics)">
          <ul className="mb-3 space-y-1 text-sm">
            {f.documents.map((d) => (
              <li key={d.id} className="flex items-center gap-2">
                <a href={d.url ?? '#'} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">
                  {d.originalName ?? d.id}
                </a>
                <span className="text-xs text-slate-500">{Math.round(d.size / 1024)} Ko</span>
                <Button
                  variant="ghost"
                  onClick={() => setF({ ...f, documents: f.documents.filter((x) => x.id !== d.id) })}
                >
                  Retirer
                </Button>
              </li>
            ))}
            {f.documents.length === 0 && <li className="text-slate-500">Aucun document.</li>}
          </ul>
          <UploadButton kind="document" onUploaded={(a) => setF((x) => ({ ...x, documents: [...x.documents, a] }))} />
        </Card>
        <PlacementPicker
          value={f.placements}
          onChange={(placements) => setF({ ...f, placements })}
          sectionType="tenders"
          moduleKey="tenders"
          intro="Un appel d'offres peut être affiché sur plusieurs sites du groupe."
        />
      </div>
    </>
  );
}
