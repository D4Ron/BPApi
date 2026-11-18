import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyError } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { Redis } from 'ioredis';
import type { Config } from './config.ts';
import type { AppContext } from './context.ts';
import { createDb } from './db/client.ts';
import { ClamAV } from './lib/clamav.ts';
import { SecretBox } from './lib/crypto.ts';
import { AppError, pickLocale, toProblem } from './lib/errors.ts';
import { type Jobs, NoopJobs } from './lib/jobs.ts';
import { Storage } from './lib/storage.ts';
import { MODULES } from './modules/index.ts';
import accessPlugin from './plugins/access.ts';
import adminRoutes from './routes/admin/index.ts';
import healthRoutes from './routes/health.ts';
import ingestRoutes from './routes/ingest/index.ts';
import publicRoutes from './routes/public/index.ts';
import { ModuleService } from './services/modules.ts';
import { SiteDirectory } from './services/sites.ts';
import { ContentEvents } from './services/webhooks.ts';

export type BuildOptions = { config: Config; jobs?: Jobs; logger?: boolean; av?: AppContext['av'] };

export async function buildApp({ config, jobs = new NoopJobs(), logger = true, av }: BuildOptions) {
  const app = Fastify({
    logger: logger
      ? {
          level: config.LOG_LEVEL,
          // Secrets are never logged.
          redact: [
            'req.headers.cookie',
            'req.headers.authorization',
            'req.headers["x-bonplan-key"]',
            'req.headers["x-csrf-token"]',
            'res.headers["set-cookie"]',
          ],
        }
      : false,
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 256 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const { db, pool } = createDb(config.DATABASE_URL, config.DATABASE_POOL_MAX);
  const redis = config.VALKEY_URL
    ? new Redis(config.VALKEY_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false })
    : null;
  redis?.on('error', (err) => app.log.warn({ err: err.message }, 'valkey error'));
  const box = new SecretBox(config.APP_ENCRYPTION_KEY);
  const ctx: AppContext = {
    config,
    db,
    storage: new Storage(config),
    jobs,
    box,
    sites: new SiteDirectory(db),
    modules: new ModuleService(db, MODULES),
    events: new ContentEvents(db, jobs, box, app.log),
    av: av !== undefined ? av : config.CLAMAV_HOST ? new ClamAV(config.CLAMAV_HOST, config.CLAMAV_PORT) : null,
    pingValkey: redis ? () => redis.ping() : null,
  };
  app.decorate('ctx', ctx);
  app.addHook('onClose', async () => {
    await pool.end();
    redis?.disconnect();
  });

  /* ---------- Security plugins ---------- */
  const assetOrigin = new URL(config.PUBLIC_ASSET_BASE_URL).origin;
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', assetOrigin],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        objectSrc: ["'none'"],
        // In dev, assets come from http://localhost:9110; upgrading them would break images.
        upgradeInsecureRequests: config.NODE_ENV === 'production' ? [] : null,
      },
    },
    // Public JSON is read cross-origin by the sites (CORS decides who).
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });
  await app.register(cookie);

  // CORS only for the public read API, per site allowlist. Admin is same-origin; ingest is server-to-server.
  await app.register(cors, {
    delegator: (req, cb) => {
      const m = /^\/v1\/sites\/([^/?#]+)/.exec(req.url ?? '');
      const origin = req.headers.origin;
      if (!m?.[1] || !origin) return cb(null, { origin: false });
      ctx.sites.bySlug(decodeURIComponent(m[1])).then(
        (site) =>
          cb(null, {
            origin: site?.allowedOrigins.includes(origin) ? origin : false,
            methods: ['GET', 'HEAD'],
            allowedHeaders: ['X-BonPlan-Key', 'Content-Type', 'If-None-Match'],
            exposedHeaders: ['ETag'],
            maxAge: 600,
          }),
        (err: Error) => cb(err),
      );
    },
  });

  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
    ...(redis ? { redis, nameSpace: 'bonplan-rl:' } : {}),
    skipOnError: true,
    errorResponseBuilder: () => new AppError(429, 'rate_limited'),
  });
  await app.register(multipart, { limits: { files: 1, fields: 5, fileSize: 20 * 1024 * 1024 } });

  /* ---------- OpenAPI ---------- */
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Bon Plan API',
        version: '1.0.0',
        description:
          'Source unique de la section « Bon Plan » des sites du groupe. Les sites lisent des données, jamais de mise en page.',
      },
      components: {
        securitySchemes: {
          publishableKey: { type: 'apiKey', in: 'header', name: 'X-BonPlan-Key' },
          adminSession: { type: 'apiKey', in: 'cookie', name: '__Host-bp_session' },
          secretKey: { type: 'http', scheme: 'bearer', description: 'Clé secrète sk_… (serveur à serveur)' },
          csrfToken: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
        },
      },
      tags: [
        { name: 'public', description: 'Lecture publique (clé publiable)' },
        { name: 'admin', description: 'Back-office (session + CSRF)' },
        { name: 'ingest', description: 'Ingestion (clé secrète, serveur à serveur)' },
        { name: 'health' },
      ],
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs', staticCSP: true });

  await app.register(accessPlugin);

  /* ---------- Errors: RFC 9457, never a stack trace ---------- */
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const locale = pickLocale(req.query, req.headers['accept-language']);
    let problem: ReturnType<typeof toProblem>;
    if (err instanceof AppError) {
      problem = toProblem(err.status, err.code, locale, {
        ...(err.detailOverride ? { detail: err.detailOverride } : {}),
        ...(err.errors ? { errors: err.errors } : {}),
      });
    } else if (hasZodFastifySchemaValidationErrors(err)) {
      const where = err.validationContext ?? 'body';
      problem = toProblem(400, 'validation_failed', locale, {
        errors: err.validation.map((v) => ({
          path: [where, ...v.instancePath.split('/').filter(Boolean)].join('.'),
          message: v.message ?? 'invalide',
        })),
      });
    } else if (err.code === 'FST_REQ_FILE_TOO_LARGE' || err.statusCode === 413) {
      problem = toProblem(413, 'payload_too_large', locale);
    } else if (err.statusCode === 415) {
      problem = toProblem(415, 'unsupported_media_type', locale);
    } else if (err.statusCode === 429) {
      problem = toProblem(429, 'rate_limited', locale);
    } else if (pgCode(err) === '23505') {
      problem = toProblem(409, 'conflict', locale);
    } else if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      problem = toProblem(400, 'bad_request', locale);
    } else {
      req.log.error({ err }, 'unhandled error');
      problem = toProblem(500, 'internal', locale);
    }
    reply.code(problem.status).type('application/problem+json').send(problem);
  });

  /* ---------- Routes ---------- */
  await app.register(healthRoutes);
  await app.register(publicRoutes, { prefix: '/v1/sites/:site' });
  await app.register(adminRoutes, { prefix: '/v1/admin' });
  await app.register(ingestRoutes, { prefix: '/v1/ingest' });
  for (const m of MODULES) {
    if (m.publicRoutes) await app.register(m.publicRoutes, { prefix: '/v1/sites/:site' });
    if (m.adminRoutes) await app.register(m.adminRoutes, { prefix: '/v1/admin' });
  }
  app.get('/v1/openapi.json', { config: { access: { kind: 'none' } }, schema: { hide: true } }, async () =>
    app.swagger(),
  );

  /* ---------- Admin SPA, served at /admin (same origin: simple cookies) ---------- */
  const adminDir = config.ADMIN_DIST_DIR ?? fileURLToPath(new URL('../../admin/dist', import.meta.url));
  const hasAdmin = existsSync(adminDir);
  if (hasAdmin) {
    await app.register(fastifyStatic, { root: adminDir, prefix: '/admin/', index: ['index.html'] });
  }
  app.get('/admin', { schema: { hide: true } }, (_req, reply) => reply.redirect('/admin/'));
  app.get('/', { schema: { hide: true } }, async () => ({ name: 'Bon Plan API', docs: '/docs', admin: '/admin/' }));

  app.setNotFoundHandler((req, reply) => {
    if (hasAdmin && req.method === 'GET' && req.url.startsWith('/admin/') && !req.url.includes('.')) {
      return reply.type('text/html').sendFile('index.html');
    }
    const locale = pickLocale(req.query, req.headers['accept-language']);
    reply
      .code(404)
      .type('application/problem+json')
      .send(toProblem(404, 'not_found', locale));
  });

  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;

/** Postgres error code, also when Drizzle wraps the driver error in `cause`. */
function pgCode(err: unknown): string | undefined {
  for (
    let e = err as { code?: unknown; cause?: unknown } | undefined, i = 0;
    e && i < 5;
    e = e.cause as typeof e, i++
  ) {
    if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return e.code;
  }
  return undefined;
}
