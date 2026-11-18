/** Article writes shared by the admin routes and the ingestion API. */
import type { Admin } from '@kapi/bonplan-contracts';
import { and, eq, inArray, like, ne, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Tx } from '../../db/client.ts';
import { isVisible } from '../../db/schema/content.ts';
import { AppError } from '../../lib/errors.ts';
import { renderMarkdown } from '../../lib/markdown.ts';
import { slugify } from '../../lib/slug.ts';
import { type articles, articleTranslations } from './schema.ts';

export type ArticleRow = typeof articles.$inferSelect;
type TranslationInput = Pick<
  Admin.ArticleBody['translations'][number],
  'locale' | 'title' | 'slug' | 'excerpt' | 'bodyMd'
>;

/**
 * Slugs are unique per language (an article is fetched by slug). An explicit slug that is taken is
 * a conflict; a slug derived from the title gets a numeric suffix instead.
 */
async function resolveSlugs(tx: Tx, articleId: string | null, trs: TranslationInput[]) {
  const out = new Map<string, string>();
  for (const t of trs) {
    const base = t.slug ?? slugify(t.title);
    const taken = await tx
      .select({ slug: articleTranslations.slug })
      .from(articleTranslations)
      .where(
        and(
          eq(articleTranslations.locale, t.locale),
          or(eq(articleTranslations.slug, base), like(articleTranslations.slug, `${base}-%`)),
          ...(articleId ? [ne(articleTranslations.articleId, articleId)] : []),
        ),
      );
    const used = new Set(taken.map((r) => r.slug));
    if (!used.has(base)) {
      out.set(t.locale, base);
      continue;
    }
    if (t.slug) {
      throw new AppError(409, 'conflict', { detail: `Le slug « ${base} » (${t.locale}) est déjà utilisé.` });
    }
    let n = 2;
    while (used.has(`${base}-${n}`)) n++;
    out.set(t.locale, `${base}-${n}`);
  }
  return out;
}

export async function writeTranslations(tx: Tx, articleId: string, trs: TranslationInput[], replace: boolean) {
  const slugs = await resolveSlugs(tx, articleId, trs);
  if (replace) await tx.delete(articleTranslations).where(eq(articleTranslations.articleId, articleId));
  await tx.insert(articleTranslations).values(
    trs.map((t) => ({
      articleId,
      locale: t.locale,
      title: t.title,
      slug: slugs.get(t.locale)!,
      excerpt: t.excerpt,
      bodyMd: t.bodyMd,
      bodyHtml: renderMarkdown(t.bodyMd),
    })),
  );
}

export async function translationsOf(app: FastifyInstance, ids: string[]) {
  if (!ids.length) return [];
  return app.ctx.db.select().from(articleTranslations).where(inArray(articleTranslations.articleId, ids));
}

export const articleVisible = (a: ArticleRow) => isVisible(a);
