/**
 * Machine translation for the editors (DeepL). The key stays on the server: the admin sends the
 * texts of one language and gets them back in another, to review before saving. Nothing is stored.
 *
 * DEEPL_API_KEY: any DeepL API key; one ending with ":fx" goes to the free endpoint, any other to
 * the paid one. Every character sent counts against the account's credit, so empty fields are skipped.
 * Unset: the route answers 503 and the admin hides the button.
 */
import { Admin } from '@kapi/bonplan-contracts';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/errors.ts';

/** DeepL language codes: English and Portuguese need a variant as a target. */
const SOURCE: Record<string, string> = { fr: 'FR', en: 'EN', pt: 'PT', es: 'ES', de: 'DE', it: 'IT' };
const TARGET: Record<string, string> = { fr: 'FR', en: 'EN-GB', pt: 'PT-PT', es: 'ES', de: 'DE', it: 'IT' };

export function deeplEndpoint(key: string, override?: string) {
  if (override) return override.replace(/\/+$/, '');
  return key.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
}

const translate: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.ctx;
  const tags = ['admin'];

  app.get(
    '/translate/status',
    {
      config: { access: { kind: 'admin' } },
      schema: { tags, summary: 'Traduction automatique disponible ?', response: { 200: Admin.TranslateStatus } },
    },
    async (req) => {
      const key = config.DEEPL_API_KEY;
      const languages = Object.keys(TARGET);
      if (!key) return { available: false, languages, usage: null };
      // The credit left, so editors can see it shrink; if DeepL can't be reached the bar still shows.
      let usage: { used: number; limit: number } | null = null;
      try {
        const res = await fetch(`${deeplEndpoint(key, config.DEEPL_API_URL)}/v2/usage`, {
          headers: { Authorization: `DeepL-Auth-Key ${key}` },
          signal: AbortSignal.timeout(5_000),
        });
        if (res.ok) {
          const u = (await res.json()) as { character_count?: number; character_limit?: number };
          if (Number.isInteger(u.character_count) && Number.isInteger(u.character_limit)) {
            usage = { used: u.character_count!, limit: u.character_limit! };
          }
        } else req.log.warn({ status: res.status }, 'deepl usage error');
      } catch (e) {
        req.log.warn({ err: (e as Error).message }, 'deepl usage unreachable');
      }
      return { available: true, languages, usage };
    },
  );

  app.post(
    '/translate',
    {
      config: { access: { kind: 'admin' }, rateLimit: { max: 60, timeWindow: '1 minute' } },
      bodyLimit: 128 * 1024,
      schema: {
        tags,
        summary: 'Traduire des textes (DeepL), à relire avant d’enregistrer',
        body: Admin.TranslateBody,
        response: { 200: Admin.TranslateResult },
      },
    },
    async (req) => {
      const key = config.DEEPL_API_KEY;
      if (!key) throw new AppError(503, 'translation_unavailable');
      const { texts, source, target } = req.body;
      const sourceLang = SOURCE[source];
      const targetLang = TARGET[target];
      if (!sourceLang || !targetLang || source === target) {
        throw new AppError(400, 'validation_failed', {
          errors: [{ path: 'body.target', message: 'langue non prise en charge' }],
        });
      }
      // Empty strings are kept as they are (DeepL rejects them) and put back in place afterwards.
      const indexes = texts.flatMap((t, i) => (t.trim() ? [i] : []));
      if (!indexes.length) return { texts };
      let res: Response;
      try {
        res = await fetch(`${deeplEndpoint(key, config.DEEPL_API_URL)}/v2/translate`, {
          method: 'POST',
          headers: { Authorization: `DeepL-Auth-Key ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: indexes.map((i) => texts[i]),
            source_lang: sourceLang,
            target_lang: targetLang,
            preserve_formatting: true,
          }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (e) {
        req.log.warn({ err: (e as Error).message }, 'deepl unreachable');
        throw new AppError(502, 'translation_failed');
      }
      if (res.status === 456) throw new AppError(429, 'translation_quota');
      if (!res.ok) {
        req.log.warn({ status: res.status }, 'deepl error');
        throw new AppError(502, 'translation_failed');
      }
      const data = (await res.json()) as { translations: { text: string }[] };
      const out = [...texts];
      indexes.forEach((i, n) => {
        out[i] = data.translations[n]?.text ?? texts[i]!;
      });
      return { texts: out };
    },
  );
};
export default translate;
