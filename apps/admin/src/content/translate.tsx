/**
 * "Traduire avec DeepL": fills the current language's fields from another language, through the
 * API (the DeepL key stays on the server). The result is a draft to review; nothing is saved until
 * the editor clicks Enregistrer. Hidden when the server has no DeepL key.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Languages } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.ts';
import { Button, ErrorBox } from '../ui.tsx';

type Usage = { used: number; limit: number };

export function useTranslationStatus() {
  const q = useQuery({
    queryKey: ['translate-status'],
    queryFn: () => api<{ available: boolean; languages: string[]; usage: Usage | null }>('GET', '/translate/status'),
    staleTime: 5 * 60_000,
    retry: false,
  });
  return q.data?.available ? q.data : null;
}

const fmt = (n: number) => n.toLocaleString('fr-FR');

/** "Crédit DeepL : 998 766 caractères restants sur 1 000 000", amber under 10 %, red when spent. */
function Credit({ usage }: { usage: Usage }) {
  const left = Math.max(0, usage.limit - usage.used);
  const share = usage.limit ? left / usage.limit : 0;
  const color = left === 0 ? 'text-red-700' : share < 0.1 ? 'text-amber-700' : 'text-slate-500';
  return (
    <span className={`ml-auto text-xs ${color}`} title={`${fmt(usage.used)} caractères déjà utilisés`}>
      Crédit DeepL : {fmt(left)} caractère{left > 1 ? 's' : ''} restant{left > 1 ? 's' : ''} sur {fmt(usage.limit)}
    </span>
  );
}

type Fields<T> = Extract<keyof T, string>;

export function TranslateButton<T extends { locale: string }>({
  items,
  target,
  fields,
  onFill,
}: {
  items: T[];
  /** The language being edited. */
  target: string;
  /** The text fields to translate (strings or null). */
  fields: Fields<T>[];
  onFill: (patch: Partial<T>) => void;
}) {
  const qc = useQueryClient();
  const status = useTranslationStatus();
  const languages = status?.languages;
  const sources = items.filter((t) => t.locale !== target && fields.some((f) => String(t[f] ?? '').trim()));
  const [source, setSource] = useState<string>('');
  const from = sources.find((t) => t.locale === source) ?? sources.find((t) => t.locale === 'fr') ?? sources[0];
  const current = items.find((t) => t.locale === target);

  const run = useMutation({
    mutationFn: async () => {
      if (!from) return null;
      const texts = fields.map((f) => String(from[f] ?? ''));
      const r = await api<{ texts: string[] }>('POST', '/translate', { texts, source: from.locale, target });
      return Object.fromEntries(fields.map((f, i) => [f, r.texts[i] || null])) as Partial<T>;
    },
    onSuccess: (patch) => {
      if (patch) onFill(patch);
    },
    // The credit shown goes down after each translation (and is refreshed if DeepL refused it).
    onSettled: () => qc.invalidateQueries({ queryKey: ['translate-status'] }),
  });

  if (!languages || !from || !languages.includes(target) || !languages.includes(from.locale)) return null;
  const hasText = current && fields.some((f) => String(current[f] ?? '').trim());

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-brand-50/60 px-3 py-2 text-sm">
      <Languages className="size-4 text-brand-600" aria-hidden />
      <span className="text-slate-600">Remplir cette langue depuis</span>
      <select
        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-sm uppercase"
        value={from.locale}
        onChange={(e) => setSource(e.target.value)}
        aria-label="Langue d'origine"
      >
        {sources.map((t) => (
          <option key={t.locale} value={t.locale}>
            {t.locale}
          </option>
        ))}
      </select>
      <Button
        variant="secondary"
        disabled={run.isPending}
        onClick={() => {
          if (hasText && !confirm('Remplacer les textes de cette langue par la traduction ?')) return;
          run.mutate();
        }}
      >
        {run.isPending ? 'Traduction…' : 'Traduire avec DeepL'}
      </Button>
      <span className="text-xs text-slate-500">Relisez avant d’enregistrer.</span>
      {status?.usage && <Credit usage={status.usage} />}
      {run.error ? (
        <div className="w-full">
          <ErrorBox error={run.error} />
        </div>
      ) : null}
    </div>
  );
}
