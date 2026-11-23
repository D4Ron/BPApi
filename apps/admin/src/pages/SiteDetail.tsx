import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { type ApiKey, api, formatDate, type ModuleInfo, type Section, type Site } from '../api.ts';
import { useMe } from '../auth.tsx';
import { UploadButton } from '../content/shared.tsx';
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
  Secret,
  Select,
  Table,
  Td,
} from '../ui.tsx';
import { ConnectionCard } from './site/Connection.tsx';
import { PageLayoutCard } from './site/PageLayout.tsx';

const list = (s: string) =>
  s
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter(Boolean);

export function SiteDetailPage() {
  const { id } = useParams({ from: '/sites/$id' });
  const me = useMe();
  const site = useQuery({ queryKey: ['site', id], queryFn: () => api<Site>('GET', `/sites/${id}`) });
  if (site.isPending) return <Loading />;
  if (site.error) return <ErrorBox error={site.error} />;
  const isSuper = me.role === 'super_admin';
  return (
    <>
      <PageTitle>
        {site.data.name} <span className="text-base font-normal text-slate-500">({site.data.slug})</span>
      </PageTitle>
      <div className="space-y-6">
        {isSuper && <ConnectionCard site={site.data} />}
        {isSuper && <PageLayoutCard site={site.data} />}
        <Sections site={site.data} />
        {isSuper && <Branding site={site.data} />}
        {isSuper && <SiteSettings site={site.data} />}
        {isSuper && <Keys site={site.data} />}
      </div>
    </>
  );
}

/** The site's logo and colours, shown on its card (on hover and when selected) and in the preview. */
function Branding({ site }: { site: Site }) {
  const qc = useQueryClient();
  const [color, setColor] = useState(site.branding.color ?? '#036eb1');
  const [accent, setAccent] = useState(site.branding.accent ?? '#0b2a4a');
  const [logo, setLogo] = useState<{ id: string; url: string | null } | null>(
    site.branding.logoAssetId ? { id: site.branding.logoAssetId, url: site.branding.logoUrl } : null,
  );
  const save = useMutation({
    mutationFn: () =>
      api<Site>('PATCH', `/sites/${site.id}`, {
        brandColor: color,
        brandAccent: accent,
        logoAssetId: logo?.id ?? null,
      }),
    onSuccess: (s) => {
      qc.setQueryData(['site', site.id], s);
      qc.invalidateQueries({ queryKey: ['sites'] });
    },
  });
  const colors: [string, string, (v: string) => void][] = [
    ['Couleur principale', color, setColor],
    ['Couleur secondaire', accent, setAccent],
  ];
  return (
    <Card
      title="Logo et couleurs"
      subtitle="Affichés sur la carte du site (au survol et à la sélection) et dans l’aperçu."
    >
      <div className="grid gap-6 md:grid-cols-[auto_1fr]">
        <div
          className="relative flex h-32 w-56 items-center justify-center overflow-hidden rounded-2xl border bg-white p-4"
          style={{ borderColor: color }}
        >
          <span
            aria-hidden
            className="absolute inset-x-0 top-0 h-1"
            style={{ background: `linear-gradient(90deg, ${color}, ${accent})` }}
          />
          {logo?.url ? (
            <img src={logo.url} alt={site.name} className="max-h-20 max-w-full object-contain" />
          ) : (
            <span className="font-display text-lg font-bold" style={{ color }}>
              {site.name}
            </span>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {colors.map(([label, value, set]) => (
            <Field key={label} label={label}>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
                  aria-label={label}
                />
                <Input value={value} onChange={(e) => set(e.target.value)} className="font-mono" />
              </div>
            </Field>
          ))}
          <div className="space-y-2 sm:col-span-2">
            <span className="text-sm font-medium text-slate-700">Logo</span>
            <UploadButton kind="image" onUploaded={(a) => setLogo({ id: a.id, url: a.url })} />
            {logo && (
              <Button variant="ghost" onClick={() => setLogo(null)}>
                Retirer le logo
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              Enregistrer
            </Button>
            {save.isSuccess && <Badge color="green">Enregistré</Badge>}
          </div>
          <div className="sm:col-span-2">
            <ErrorBox error={save.error} />
          </div>
        </div>
      </div>
    </Card>
  );
}

function SiteSettings({ site }: { site: Site }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: site.name,
    locales: site.locales.join(', '),
    defaultLocale: site.defaultLocale,
    routeBase: site.routeBase,
    allowedOrigins: site.allowedOrigins.join('\n'),
    revalidateWebhookUrl: site.revalidateWebhookUrl ?? '',
    notificationEmails: site.notificationEmails.join(', '),
    autoPublishIngested: site.autoPublishIngested,
    captchaRequired: site.captchaRequired,
  });
  const set = (k: keyof typeof f) => (v: string | boolean) => setF({ ...f, [k]: v });
  const save = useMutation({
    mutationFn: () =>
      api<Site>('PATCH', `/sites/${site.id}`, {
        name: f.name,
        locales: list(f.locales),
        defaultLocale: f.defaultLocale,
        routeBase: f.routeBase,
        allowedOrigins: list(f.allowedOrigins),
        revalidateWebhookUrl: f.revalidateWebhookUrl || null,
        notificationEmails: list(f.notificationEmails),
        autoPublishIngested: f.autoPublishIngested,
        captchaRequired: f.captchaRequired,
      }),
    onSuccess: (s) => {
      qc.setQueryData(['site', site.id], s);
      qc.invalidateQueries({ queryKey: ['sites'] });
    },
  });
  const [secret, setSecret] = useState<string | null>(null);
  const rotate = useMutation({
    mutationFn: () => api<{ webhookSecret: string }>('POST', `/sites/${site.id}/webhook-secret`),
    onSuccess: (r) => {
      setSecret(r.webhookSecret);
      qc.invalidateQueries({ queryKey: ['site', site.id] });
    },
  });
  return (
    <Card title="Réglages du site">
      <form
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Nom">
          <Input value={f.name} onChange={(e) => set('name')(e.target.value)} />
        </Field>
        <Field label="Chemin de base" hint="ex. /bon-plan ou /bons-plans">
          <Input value={f.routeBase} onChange={(e) => set('routeBase')(e.target.value)} />
        </Field>
        <Field label="Langues" hint="séparées par des virgules : fr, en, pt">
          <Input value={f.locales} onChange={(e) => set('locales')(e.target.value)} />
        </Field>
        <Field label="Langue par défaut">
          <Input value={f.defaultLocale} onChange={(e) => set('defaultLocale')(e.target.value)} />
        </Field>
        <Field label="Origines autorisées (CORS)" hint="une par ligne, ex. https://diwa-industries.com">
          <textarea
            className="min-h-24 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm"
            value={f.allowedOrigins}
            onChange={(e) => set('allowedOrigins')(e.target.value)}
          />
        </Field>
        <div className="space-y-4">
          <Field label="URL du webhook de revalidation">
            <Input
              type="url"
              value={f.revalidateWebhookUrl}
              onChange={(e) => set('revalidateWebhookUrl')(e.target.value)}
            />
          </Field>
          <Field label="E-mails de notification">
            <Input value={f.notificationEmails} onChange={(e) => set('notificationEmails')(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-col gap-2">
          <Checkbox
            label="Publier automatiquement le contenu ingéré"
            checked={f.autoPublishIngested}
            onChange={set('autoPublishIngested')}
          />
          <Checkbox label="Captcha obligatoire" checked={f.captchaRequired} onChange={set('captchaRequired')} />
        </div>
        <div className="flex flex-wrap items-center gap-2 md:col-span-2">
          <Button type="submit" disabled={save.isPending}>
            Enregistrer
          </Button>
          {save.isSuccess && <Badge color="green">Enregistré</Badge>}
          <span className="flex-1" />
          <span className="text-sm text-slate-500">
            Secret du webhook : {site.hasWebhookSecret ? 'défini' : 'aucun'}
          </span>
          <Button variant="secondary" onClick={() => rotate.mutate()} disabled={rotate.isPending}>
            {site.hasWebhookSecret ? 'Régénérer le secret' : 'Générer un secret'}
          </Button>
        </div>
      </form>
      <div className="mt-4 space-y-3">
        <ErrorBox error={save.error ?? rotate.error} />
        {secret && (
          <Secret
            value={secret}
            note="Secret du webhook : copiez-le maintenant dans la configuration du site, il ne sera plus affiché."
          />
        )}
      </div>
    </Card>
  );
}

function Sections({ site }: { site: Site }) {
  const qc = useQueryClient();
  const key = ['sections', site.id];
  const sections = useQuery({ queryKey: key, queryFn: () => api<Section[]>('GET', `/sites/${site.id}/sections`) });
  const modules = useQuery({ queryKey: ['modules'], queryFn: () => api<ModuleInfo[]>('GET', '/modules') });
  const enabledTypes = new Set(
    (modules.data ?? [])
      .filter((m) => m.sites.find((s) => s.siteId === site.id)?.enabled)
      .flatMap((m) => m.sectionTypes),
  );
  const [draft, setDraft] = useState({ slug: '', type: 'promotions', title: '', linkUrl: '', position: '0' });
  const create = useMutation({
    mutationFn: () =>
      api('POST', `/sites/${site.id}/sections`, {
        slug: draft.slug,
        type: draft.type,
        titles: { [site.defaultLocale]: draft.title },
        position: Number(draft.position) || 0,
        linkUrl: draft.type === 'link' ? draft.linkUrl : null,
      }),
    onSuccess: () => {
      setDraft({ slug: '', type: 'promotions', title: '', linkUrl: '', position: '0' });
      qc.invalidateQueries({ queryKey: key });
    },
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: object }) => api('PATCH', `/sections/${id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api('DELETE', `/sections/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  return (
    <Card title="Sections (menu Bon Plan)">
      <p className="mb-3 text-sm text-slate-500">
        Les sections sont des données : « Événements » ou « Partenariats » se créent ici sans code. Une section « lien »
        pointe vers une page du site (ex. /carriere).
      </p>
      {sections.isPending ? (
        <Loading />
      ) : (
        <Table head={['Ordre', 'Slug', 'Type', 'Titres', 'Visible', '']}>
          {sections.data?.map((s) => (
            <SectionRow
              key={s.id}
              s={s}
              onSave={(body) => update.mutate({ id: s.id, body })}
              onDelete={() =>
                confirm(`Supprimer la section « ${s.slug} » et ses emplacements ?`) && remove.mutate(s.id)
              }
            />
          ))}
        </Table>
      )}
      <form
        className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-6"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Input
          placeholder="slug"
          required
          value={draft.slug}
          onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
        />
        <Select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
          {['promotions', 'articles'].map((t) => (
            <option key={t} value={t} disabled={!enabledTypes.has(t as never)}>
              {t}
              {!enabledTypes.has(t as never) ? ' (module inactif)' : ''}
            </option>
          ))}
          <option value="link">lien</option>
        </Select>
        <Input
          placeholder={`Titre (${site.defaultLocale})`}
          required
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
        <Input
          placeholder="/carriere"
          disabled={draft.type !== 'link'}
          value={draft.linkUrl}
          onChange={(e) => setDraft({ ...draft, linkUrl: e.target.value })}
        />
        <Input
          type="number"
          min={0}
          value={draft.position}
          onChange={(e) => setDraft({ ...draft, position: e.target.value })}
        />
        <Button type="submit" disabled={create.isPending}>
          Ajouter
        </Button>
      </form>
      <div className="mt-3">
        <ErrorBox error={create.error ?? update.error ?? remove.error} />
      </div>
    </Card>
  );
}

function SectionRow({ s, onSave, onDelete }: { s: Section; onSave: (b: object) => void; onDelete: () => void }) {
  const [titles, setTitles] = useState(JSON.stringify(s.titles));
  const [position, setPosition] = useState(String(s.position));
  useEffect(() => {
    setTitles(JSON.stringify(s.titles));
    setPosition(String(s.position));
  }, [s]);
  let parsed: Record<string, string> | null = null;
  try {
    parsed = JSON.parse(titles);
  } catch {}
  return (
    <tr>
      <Td>
        <Input
          className="w-20"
          type="number"
          value={position}
          onChange={(e) => setPosition(e.target.value)}
          onBlur={() => Number(position) !== s.position && onSave({ position: Number(position) })}
        />
      </Td>
      <Td>
        <code>{s.slug}</code>
      </Td>
      <Td>
        <Badge color={s.type === 'link' ? 'slate' : 'brand'}>{s.type}</Badge>
        {s.linkUrl && <div className="mt-1 text-xs text-slate-500">{s.linkUrl}</div>}
      </Td>
      <Td>
        <Input
          className="font-mono text-xs"
          value={titles}
          onChange={(e) => setTitles(e.target.value)}
          onBlur={() => parsed && titles !== JSON.stringify(s.titles) && onSave({ titles: parsed })}
        />
        {!parsed && <span className="text-xs text-red-600">JSON invalide</span>}
      </Td>
      <Td>
        <Checkbox label="" checked={s.visible} onChange={(v) => onSave({ visible: v })} />
      </Td>
      <Td>
        <Button variant="ghost" onClick={onDelete}>
          Supprimer
        </Button>
      </Td>
    </tr>
  );
}

function Keys({ site }: { site: Site }) {
  const qc = useQueryClient();
  const key = ['keys', site.id];
  const keys = useQuery({ queryKey: key, queryFn: () => api<ApiKey[]>('GET', `/sites/${site.id}/keys`) });
  const [name, setName] = useState('');
  const [type, setType] = useState<'publishable' | 'secret'>('publishable');
  const [secret, setSecret] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () =>
      api<{ key: ApiKey; secret: string }>('POST', `/sites/${site.id}/keys`, {
        name,
        type,
        scopes: type === 'secret' ? ['articles:write', 'assets:write'] : [],
      }),
    onSuccess: (r) => {
      setSecret(r.secret);
      setName('');
      qc.invalidateQueries({ queryKey: key });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api('POST', `/keys/${id}/revoke`),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  return (
    <Card title="Clés API">
      <p className="mb-3 text-sm text-slate-500">
        Clé publiable (pk_…) : lecture publique, en-tête X-BonPlan-Key. Clé secrète (sk_…) : ingestion serveur à
        serveur, jamais dans un navigateur.
      </p>
      {secret && (
        <div className="mb-4">
          <Secret
            value={secret}
            note="Copiez la clé maintenant : seule son empreinte est conservée, elle ne sera plus affichée."
          />
        </div>
      )}
      <Table head={['Nom', 'Type', 'Préfixe', 'Portées', 'Dernière utilisation', 'État', '']}>
        {keys.data?.map((k) => (
          <tr key={k.id}>
            <Td>{k.name}</Td>
            <Td>{k.type === 'publishable' ? 'publiable' : 'secrète'}</Td>
            <Td>
              <code>{k.prefix}…</code>
            </Td>
            <Td className="text-xs">{k.scopes.join(', ') || '—'}</Td>
            <Td>{formatDate(k.lastUsedAt)}</Td>
            <Td>{k.revokedAt ? <Badge color="red">révoquée</Badge> : <Badge color="green">active</Badge>}</Td>
            <Td>
              {!k.revokedAt && (
                <Button
                  variant="ghost"
                  onClick={() => confirm(`Révoquer la clé « ${k.name} » ?`) && revoke.mutate(k.id)}
                >
                  Révoquer
                </Button>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      <form
        className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Input
          className="max-w-xs"
          placeholder="Nom (ex. Diwa production)"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Select className="max-w-40" value={type} onChange={(e) => setType(e.target.value as 'publishable' | 'secret')}>
          <option value="publishable">Publiable</option>
          <option value="secret">Secrète</option>
        </Select>
        <Button type="submit" disabled={create.isPending}>
          Créer une clé
        </Button>
      </form>
      <div className="mt-3">
        <ErrorBox error={create.error ?? revoke.error} />
      </div>
    </Card>
  );
}
