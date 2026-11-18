/**
 * Outgoing cache-revalidation webhooks (CLAUDE.md §5).
 *
 * A content change is compared before/after, per site it is placed on:
 *   hidden → visible  : content.published
 *   visible → visible : content.updated
 *   visible → hidden  : content.unpublished
 * Future `publishAt` / `unpublishAt` moments are scheduled as pg-boss jobs, so sites revalidate
 * when a poster goes live or expires even though visibility itself needs no cron. A tender's
 * deadline is scheduled the same way: `open` becomes `evaluating` and sites are told to revalidate.
 */
import type { ContentType, WebhookEvent } from '@kapi/bonplan-contracts';
import { and, eq } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db/client.ts';
import { isVisible } from '../db/schema/content.ts';
import { contentPlacements, sites, webhookDeliveries } from '../db/schema/core.ts';
import { hmacSha256Hex, type SecretBox } from '../lib/crypto.ts';
import { type Jobs, QUEUES } from '../lib/jobs.ts';
import { articles } from '../modules/articles/schema.ts';
import { promotions } from '../modules/promotions/schema.ts';
import { tenders } from '../modules/tenders/schema.ts';

export type VisibilityRow = {
  status: string;
  publishAt: Date | null;
  unpublishAt: Date | null;
  deletedAt: Date | null;
};

export const PLURAL: Record<ContentType, string> = {
  promotion: 'promotions',
  article: 'articles',
  tender: 'tenders',
};

/** Tags sites pass to Next.js `revalidateTag`. Mirrored in the SDK (`bonPlanTags`). */
export function cacheTags(site: string, type: ContentType, ids: string[]): string[] {
  return [`bonplan:${site}`, `bonplan:${site}:${PLURAL[type]}`, ...ids.map((id) => `bonplan:${site}:${type}:${id}`)];
}

export function signatureHeader(secret: string, rawBody: string, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${hmacSha256Hex(secret, `${t}.${rawBody}`)}`;
}

const MAX_ATTEMPTS = 12;

export type TransitionJob = {
  contentType: ContentType;
  id: string;
  kind: 'publish' | 'unpublish' | 'deadline';
  at: string;
};

const TABLES = { promotion: promotions, article: articles, tender: tenders } as const;

export class ContentEvents {
  private readonly db: Db;
  private readonly jobs: Jobs;
  private readonly box: SecretBox;
  private readonly log: FastifyBaseLogger;
  constructor(db: Db, jobs: Jobs, box: SecretBox, log: FastifyBaseLogger) {
    this.db = db;
    this.jobs = jobs;
    this.box = box;
    this.log = log;
  }

  async #loadVisibility(type: ContentType, id: string): Promise<VisibilityRow | null> {
    const t = TABLES[type];
    const [row] = await this.db
      .select({ status: t.status, publishAt: t.publishAt, unpublishAt: t.unpublishAt, deletedAt: t.deletedAt })
      .from(t)
      .where(eq(t.id, id));
    return row ?? null;
  }

  async placedSiteIds(type: ContentType, id: string): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ siteId: contentPlacements.siteId })
      .from(contentPlacements)
      .where(and(eq(contentPlacements.contentType, type), eq(contentPlacements.contentId, id)));
    return rows.map((r) => r.siteId);
  }

  /** Call after the change is committed. Never throws: webhooks must not break admin writes. */
  async onChange(input: {
    type: ContentType;
    id: string;
    before: VisibilityRow | null;
    after: VisibilityRow | null;
    sitesBefore: string[];
    sitesAfter: string[];
    /** Tenders: the deadline, scheduled so `open` turns into `evaluating` on time. */
    deadline?: Date | null;
  }) {
    try {
      const now = new Date();
      const wasVis = input.before ? isVisible(input.before, now) : false;
      const isVis = input.after ? isVisible(input.after, now) : false;
      const all = new Set([...input.sitesBefore, ...input.sitesAfter]);
      for (const siteId of all) {
        const was = wasVis && input.sitesBefore.includes(siteId);
        const is = isVis && input.sitesAfter.includes(siteId);
        const event: WebhookEvent | null =
          !was && is ? 'content.published' : was && is ? 'content.updated' : was && !is ? 'content.unpublished' : null;
        if (event) await this.enqueue(siteId, event, input.type, [input.id]);
      }
      if (input.after && input.after.status === 'published' && !input.after.deletedAt) {
        await this.#schedule(input.type, input.id, 'publish', input.after.publishAt, now);
        await this.#schedule(input.type, input.id, 'unpublish', input.after.unpublishAt, now);
      }
      if (input.type === 'tender' && input.after && !input.after.deletedAt) {
        await this.#schedule(input.type, input.id, 'deadline', input.deadline ?? null, now);
      }
    } catch (err) {
      this.log.error({ err }, 'webhook enqueue failed');
    }
  }

  async #schedule(type: ContentType, id: string, kind: TransitionJob['kind'], at: Date | null, now: Date) {
    if (!at || at <= now) return;
    const data: TransitionJob = { contentType: type, id, kind, at: at.toISOString() };
    await this.jobs.send(QUEUES.contentTransition, data, {
      startAfter: at,
      singletonKey: `${type}:${id}:${kind}:${data.at}`,
    });
  }

  /** Worker: a scheduled publishAt/unpublishAt moment arrived. Skips if the dates were edited since. */
  async runTransition(job: TransitionJob) {
    if (job.kind === 'deadline') return this.#runDeadline(job);
    const row = await this.#loadVisibility(job.contentType, job.id);
    if (!row || row.deletedAt || row.status !== 'published') return;
    const current = job.kind === 'publish' ? row.publishAt : row.unpublishAt;
    if (current?.toISOString() !== job.at) return;
    const visible = isVisible(row);
    const event: WebhookEvent | null =
      job.kind === 'publish' && visible
        ? 'content.published'
        : job.kind === 'unpublish' && !visible
          ? 'content.unpublished'
          : null;
    if (!event) return;
    for (const siteId of await this.placedSiteIds(job.contentType, job.id)) {
      await this.enqueue(siteId, event, job.contentType, [job.id]);
    }
  }

  /** Persists open → evaluating at the deadline (reads already treat it so) and tells sites. */
  async #runDeadline(job: TransitionJob) {
    const [row] = await this.db
      .update(tenders)
      .set({ phase: 'evaluating', updatedAt: new Date() })
      .where(and(eq(tenders.id, job.id), eq(tenders.phase, 'open'), eq(tenders.deadline, new Date(job.at))))
      .returning();
    if (!row || !isVisible(row)) return;
    for (const siteId of await this.placedSiteIds('tender', job.id)) {
      await this.enqueue(siteId, 'content.updated', 'tender', [job.id]);
    }
  }

  async enqueue(siteId: string, event: WebhookEvent, type: ContentType, ids: string[]) {
    const [site] = await this.db
      .select({ slug: sites.slug, url: sites.revalidateWebhookUrl })
      .from(sites)
      .where(eq(sites.id, siteId));
    if (!site?.url) return;
    const payload = { event, site: site.slug, type, ids, tags: cacheTags(site.slug, type, ids) };
    const [row] = await this.db
      .insert(webhookDeliveries)
      .values({ siteId, event, payload, nextAttemptAt: new Date() })
      .returning({ id: webhookDeliveries.id });
    if (row) await this.jobs.send(QUEUES.webhookDeliver, { deliveryId: row.id });
  }

  /** Worker: POST one delivery. Throws on failure so pg-boss retries with backoff (~24 h). */
  async deliver({ deliveryId }: { deliveryId: string }) {
    const [d] = await this.db
      .select({
        id: webhookDeliveries.id,
        status: webhookDeliveries.status,
        attempts: webhookDeliveries.attempts,
        payload: webhookDeliveries.payload,
        event: webhookDeliveries.event,
        url: sites.revalidateWebhookUrl,
        secretEnc: sites.webhookSecretEnc,
      })
      .from(webhookDeliveries)
      .innerJoin(sites, eq(sites.id, webhookDeliveries.siteId))
      .where(eq(webhookDeliveries.id, deliveryId));
    if (!d || d.status === 'delivered') return;
    const attempts = d.attempts + 1;
    const fail = async (msg: string, code: number | null) => {
      const final = attempts >= MAX_ATTEMPTS;
      await this.db
        .update(webhookDeliveries)
        .set({
          attempts,
          lastError: msg.slice(0, 500),
          lastStatusCode: code,
          status: final ? 'failed' : 'pending',
          nextAttemptAt: final ? null : new Date(Date.now() + 20_000 * 2 ** Math.min(attempts, 10)),
        })
        .where(eq(webhookDeliveries.id, d.id));
      if (!final) throw new Error(`webhook delivery ${d.id} failed: ${msg}`);
    };
    if (!d.url) return fail('site has no webhook URL', null);
    if (!d.secretEnc) return fail('site has no webhook secret', null);

    const body = JSON.stringify(d.payload);
    let res: Response;
    try {
      res = await fetch(d.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'BonPlan-Webhooks/1',
          'bonplan-event': d.event,
          'bonplan-delivery': d.id,
          'bonplan-signature': signatureHeader(this.box.open(d.secretEnc), body),
        },
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'network error', null);
    }
    if (res.status < 200 || res.status >= 300) return fail(`HTTP ${res.status}`, res.status);
    await this.db
      .update(webhookDeliveries)
      .set({ attempts, status: 'delivered', deliveredAt: new Date(), lastStatusCode: res.status, lastError: null })
      .where(eq(webhookDeliveries.id, d.id));
  }
}
