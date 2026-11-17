# Bon Plan API

The single source of the "Bon Plan" section for the Kapi Consult / OSEOR group sites. Sites read
data from it (never markup or layout). The central team edits through the admin at `/admin`.
Features beyond the core are **modules**, switched on per site.

Design brief and decisions: [CLAUDE.md](CLAUDE.md). Site integration guide: [docs/consuming.md](docs/consuming.md).

## Status: rollout phase 1 (foundation)

| Area | State |
|---|---|
| Monorepo, Docker Compose, Dockerfile | done |
| DB schema + migrations (all v1 tables, including articles and tenders) | done |
| Admin auth: argon2id, server-side sessions, CSRF, TOTP required for super admins | done |
| Sites, users and editor scopes, API keys (sha256 only, shown once), sections | done |
| Module registry + admin "Modules" page | done (`promotions` available; `articles`, `tenders`, `tender-responses` listed as planned) |
| Promotions: public read API + admin CRUD + multi-site placements | done |
| Uploads: magic-byte sniffing, sharp re-encode to WebP/AVIF variants, blur placeholder | done |
| Revalidation webhooks (signed, retried ~24 h via pg-boss, scheduled at publish/unpublish times) | done |
| SDK `@kapi/bonplan-sdk` (typed client, Next.js tags, `mergeSections`, webhook verifier) | done |
| Articles/tenders routes (phase 3), ingestion + ClamAV (phase 4), importers (phases 2–3) | not started |

## Run it locally

Requires Node 24 and Docker. pnpm comes through corepack (`corepack enable`, or prefix commands
with `corepack pnpm`).

```bash
cp .env.example .env
```

Fill in `APP_ENCRYPTION_KEY`, `IP_HASH_SALT`, `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (the file says how), then:

```bash
pnpm install
```

```bash
docker compose -f docker/compose.yml up -d
```

```bash
pnpm db:migrate && pnpm db:seed
```

```bash
pnpm --filter @kapi/bonplan-admin build && pnpm dev:api
```

- Admin: http://localhost:4100/admin/ (first login asks the super admin to enrol TOTP)
- API docs: http://localhost:4100/docs, spec at `/v1/openapi.json`
- Health: `/healthz` (liveness), `/readyz` (DB, Valkey, S3)
- MinIO console: http://localhost:9111, Mailpit: http://localhost:8035

For admin UI work with hot reload, run `pnpm dev:admin` too and open http://localhost:4101/admin/
(it proxies `/v1` to the API).

### Ports

API 4100, admin dev 4101, Postgres **5545**, Valkey 6391, MinIO 9110/9111, Mailpit 8035/1035.
Postgres moved from the planned 5441 because Windows reserves 5433–5532 on this machine
(`netsh interface ipv4 show excludedportrange protocol=tcp`). Override with `BONPLAN_PG_PORT`.

## Commands

| Command | What it does |
|---|---|
| `pnpm test` | API tests (Vitest + Testcontainers: real Postgres 18 and MinIO, Docker required) and SDK tests |
| `pnpm typecheck` | `tsc --noEmit` in every package |
| `pnpm lint` / `pnpm lint:fix` | Biome |
| `pnpm db:generate` | new SQL migration from the Drizzle schema (review it, then commit) |
| `pnpm sdk:generate` | dump the OpenAPI spec and regenerate the SDK types |
| `pnpm build` | build the admin SPA and the SDK |

## Layout

```
apps/api/            Fastify 5 server (runs TypeScript directly on Node 24, no build step)
  src/modules/<key>/ one folder per module: manifest, schema, routes
  src/plugins/access.ts  deny-by-default authz from each route's `config.access`
  drizzle/           SQL migrations (committed)
  test/              authz sweep over every route, plus feature tests
apps/admin/          Vite + React SPA in French, served by the API at /admin
packages/contracts/  zod schemas shared by api and admin; source of the OpenAPI spec
packages/sdk/        @kapi/bonplan-sdk
docker/              compose.yml (dev services), Dockerfile (API + admin)
```

## Adding a module

1. Create `apps/api/src/modules/<key>/manifest.ts` with `defineModule({...})` and list it in `modules/index.ts`.
2. Add its tables in `modules/<key>/schema.ts`, export them from `db/schema/index.ts`, run `pnpm db:generate`.
3. Add `publicRoutes` (declare `access: { kind: 'public', module: '<key>' }` so they 404 where the module is off) and `adminRoutes`. The authz sweep in `test/authz.test.ts` covers new routes automatically.
4. Add admin pages under `apps/admin/src/modules/<key>/`, then run `pnpm sdk:generate` and add SDK methods.

The module then appears on the admin "Modules" page with a settings form generated from its `settingsSchema`.
