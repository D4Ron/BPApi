import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createDb, runMigrations } from './db/client.ts';
import { PgBossJobs, QUEUES } from './lib/jobs.ts';

const config = loadConfig();

if (config.MIGRATE_ON_START) {
  const { db, pool } = createDb(config.DATABASE_URL, 1);
  await runMigrations(db);
  await pool.end();
}

const jobs = config.JOBS_ENABLED ? new PgBossJobs(config.DATABASE_URL) : undefined;
const app = await buildApp({ config, ...(jobs ? { jobs } : {}) });

if (config.S3_AUTO_CREATE_BUCKETS) await app.ctx.storage.ensureBuckets();

if (jobs) {
  await jobs.start((err) => app.log.error({ err }, 'pg-boss error'));
  await jobs.work(QUEUES.webhookDeliver, (d: { deliveryId: string }) => app.ctx.events.deliver(d));
  await jobs.work(QUEUES.contentTransition, (d: Parameters<typeof app.ctx.events.runTransition>[0]) =>
    app.ctx.events.runTransition(d),
  );
  app.addHook('onClose', () => jobs.stop());
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, async () => {
    app.log.info({ sig }, 'shutting down');
    await app.close();
    process.exit(0);
  });
}

await app.listen({ host: config.HOST, port: config.PORT });
