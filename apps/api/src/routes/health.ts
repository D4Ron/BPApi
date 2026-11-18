import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const Check = z.object({ status: z.enum(['ok', 'fail']), checks: z.record(z.string(), z.string()) });

const health: FastifyPluginAsyncZod = async (app) => {
  const none = { access: { kind: 'none' as const }, rateLimit: false as const };

  app.get('/healthz', { config: none, schema: { tags: ['health'], response: { 200: Check } } }, async () => ({
    status: 'ok' as const,
    checks: {},
  }));

  app.get(
    '/readyz',
    { config: none, schema: { tags: ['health'], response: { 200: Check, 503: Check } } },
    async (_req, reply) => {
      const { db, storage, pingValkey, av } = app.ctx;
      const checks: Record<string, string> = {};
      const run = async (name: string, fn: () => Promise<unknown>) => {
        try {
          await fn();
          checks[name] = 'ok';
        } catch {
          checks[name] = 'fail';
        }
      };
      await Promise.all([
        run('db', () => db.execute(sql`select 1`)),
        run('s3', () => storage.ping()),
        ...(pingValkey ? [run('valkey', pingValkey)] : []),
        ...(av ? [run('clamav', () => av.ping())] : []),
      ]);
      const ok = Object.values(checks).every((v) => v === 'ok');
      return reply.code(ok ? 200 : 503).send({ status: ok ? 'ok' : 'fail', checks });
    },
  );
};
export default health;
