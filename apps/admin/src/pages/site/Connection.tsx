/**
 * Connecting a site in two steps: authorise its web address, then paste one generated link into the
 * site's configuration (BONPLAN_URL). The link carries the API address, the site and a publishable
 * key, which is public by design (it only reads published content, from authorised addresses).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Globe, Link2, Plug, X } from 'lucide-react';
import { useState } from 'react';
import { type ApiKey, api, formatDate, type Site } from '../../api.ts';
import { Badge, Button, Card, ErrorBox, Input, Secret } from '../../ui.tsx';

/** Where the sites reach the API: this admin's own address (it is served by the API). */
const API_BASE = (import.meta.env.VITE_PUBLIC_API_URL as string | undefined) ?? window.location.origin;

const toOrigin = (raw: string): string | null => {
  try {
    const u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
    return u.origin;
  } catch {
    return null;
  }
};

export function ConnectionCard({ site }: { site: Site }) {
  const qc = useQueryClient();
  const [address, setAddress] = useState('');
  const [link, setLink] = useState<string | null>(null);

  const saveOrigins = useMutation({
    mutationFn: (allowedOrigins: string[]) => api<Site>('PATCH', `/sites/${site.id}`, { allowedOrigins }),
    onSuccess: (s) => {
      qc.setQueryData(['site', site.id], s);
      qc.invalidateQueries({ queryKey: ['sites'] });
      setAddress('');
    },
  });
  const origin = toOrigin(address);

  const generate = useMutation({
    mutationFn: () =>
      api<{ key: ApiKey; secret: string }>('POST', `/sites/${site.id}/keys`, {
        name: `Lien de connexion ${new Date().toLocaleDateString('fr-FR')}`,
        type: 'publishable',
        scopes: [],
      }),
    onSuccess: (r) => {
      setLink(`${API_BASE}/v1/sites/${site.slug}?key=${r.secret}`);
      qc.invalidateQueries({ queryKey: ['keys', site.id] });
      qc.invalidateQueries({ queryKey: ['site', site.id] });
    },
  });

  const connected = site.connection.lastApiCallAt;
  return (
    <Card
      title="Connexion du site"
      subtitle="Deux étapes : autoriser l'adresse du site, puis coller un lien dans sa configuration."
      actions={
        connected ? (
          <Badge color="green">Connecté · dernier appel {formatDate(connected)}</Badge>
        ) : (
          <Badge color="amber">Pas encore connecté</Badge>
        )
      }
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Globe className="size-4 text-brand-600" aria-hidden /> 1. Adresse du site web
          </h3>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (origin && !site.allowedOrigins.includes(origin)) saveOrigins.mutate([...site.allowedOrigins, origin]);
            }}
          >
            <Input
              placeholder="ex. https://www.diwa-industries.tg"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
            <Button type="submit" disabled={!origin || saveOrigins.isPending}>
              Autoriser
            </Button>
          </form>
          {address && !origin && <p className="mt-1 text-xs text-red-600">Adresse invalide.</p>}
          {origin && address && origin !== address.trim() && (
            <p className="mt-1 text-xs text-slate-500">Sera autorisée : {origin}</p>
          )}
          <ul className="mt-3 flex flex-wrap gap-2">
            {site.allowedOrigins.map((o) => (
              <li
                key={o}
                className="flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1 text-xs text-slate-700"
              >
                {o}
                <button
                  type="button"
                  title={`Retirer ${o}`}
                  onClick={() =>
                    confirm(`Ne plus autoriser ${o} ?`) &&
                    saveOrigins.mutate(site.allowedOrigins.filter((x) => x !== o))
                  }
                  className="rounded-full p-1 text-slate-400 hover:bg-white hover:text-red-600"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </li>
            ))}
            {site.allowedOrigins.length === 0 && (
              <li className="text-xs text-slate-500">
                Aucune adresse : seuls les sites qui lisent l'API côté serveur (Next.js, Django) peuvent se connecter.
              </li>
            )}
          </ul>
          <ErrorBox error={saveOrigins.error} />
        </section>

        <section>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Link2 className="size-4 text-brand-600" aria-hidden /> 2. Lien de connexion
          </h3>
          {link ? (
            <div className="space-y-3">
              <Secret
                value={link}
                note="Copiez-le maintenant : il ne sera plus affiché (vous pourrez en générer un autre)."
              />
              <div className="rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                Collez-le dans la configuration du site, sous le nom :
                <ul className="mt-1 list-disc pl-5">
                  <li>
                    <code className="font-semibold">VITE_BONPLAN_URL</code> pour les sites React/Vite (Kapi, OSEOR, PGS,
                    PLS, TRFS, Zener, Daba)
                  </li>
                  <li>
                    <code className="font-semibold">BONPLAN_URL</code> pour les sites Next.js et Django (Diwa, Bonici,
                    atogo, JCEM)
                  </li>
                </ul>
                Le site se connecte seul au prochain démarrage ; ce badge passe à « Connecté » à son premier appel.
              </div>
            </div>
          ) : (
            <>
              <p className="mb-3 text-sm text-slate-600">
                Un seul réglage côté site : ce lien contient l'adresse de l'API, le site et sa clé publique.
              </p>
              <Button icon={Plug} onClick={() => generate.mutate()} disabled={generate.isPending}>
                Générer le lien de connexion
              </Button>
            </>
          )}
          <ErrorBox error={generate.error} />
        </section>
      </div>
    </Card>
  );
}
