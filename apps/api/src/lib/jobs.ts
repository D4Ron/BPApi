/**
 * Background jobs on pg-boss (queue in Postgres, no extra broker).
 * Tests and one-off scripts can run without workers: `NoopJobs` records what would be sent.
 */
import { PgBoss } from 'pg-boss';

export const QUEUES = {
  webhookDeliver: 'webhook-deliver',
  contentTransition: 'content-transition',
} as const;

export type SendOpts = { startAfter?: Date; singletonKey?: string };

export interface Jobs {
  send(queue: string, data: object, opts?: SendOpts): Promise<void>;
  work<T>(queue: string, handler: (data: T) => Promise<void>): Promise<void>;
  stop(): Promise<void>;
}

/** 20 s doubling, capped at 4 h, 11 retries: roughly 24 h of attempts. */
const RETRY = { retryLimit: 11, retryDelay: 20, retryBackoff: true, retryDelayMax: 4 * 3600 };

export class PgBossJobs implements Jobs {
  readonly boss: PgBoss;
  constructor(connectionString: string) {
    this.boss = new PgBoss({ connectionString, schema: 'pgboss' });
  }
  async start(onError: (e: unknown) => void) {
    this.boss.on('error', onError);
    await this.boss.start();
    for (const q of Object.values(QUEUES)) await this.boss.createQueue(q, RETRY);
  }
  async send(queue: string, data: object, opts: SendOpts = {}) {
    await this.boss.send(queue, data, {
      ...(opts.startAfter ? { startAfter: opts.startAfter } : {}),
      ...(opts.singletonKey ? { singletonKey: opts.singletonKey } : {}),
    });
  }
  async work<T>(queue: string, handler: (data: T) => Promise<void>) {
    await this.boss.work<T>(queue, async (jobs) => {
      for (const job of jobs) await handler(job.data);
    });
  }
  async stop() {
    await this.boss.stop({ graceful: true, timeout: 10_000 });
  }
}

export class NoopJobs implements Jobs {
  readonly sent: { queue: string; data: object; opts: SendOpts }[] = [];
  async send(queue: string, data: object, opts: SendOpts = {}) {
    this.sent.push({ queue, data, opts });
  }
  async work() {}
  async stop() {}
}
