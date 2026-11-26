# Bon Plan API

The single source of the "Bon Plan" section for the Kapi Consult / OSEOR group sites. Sites read
data from it (never markup or layout). The central team edits through the admin at `/admin`.
Features beyond the core are **modules**, switched on per site.

Design brief and decisions: [CLAUDE.md](CLAUDE.md). Site integration guide: [docs/consuming.md](docs/consuming.md).

## Status: API built; every site connected on its `bonplan-api` branch (not merged or deployed)

| Area                                                                                                                           | State                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Foundation: monorepo, Docker, schema, admin auth (argon2id, sessions, CSRF, TOTP), sites, users, keys, sections, audit         | done                                                                           |
| Module registry + admin "Modules" page                                                                                         | done: `promotions` and `articles` available                                    |
| Promotions and articles: public read API, admin CRUD, multi-site placements                                                    | done                                                                           |
| Tenders (appels d'offres) and `tender-responses`                                                                               | removed on 2026-11-20 at Ronald's request                                      |
| Ingestion API (secret keys, idempotent, ClamAV scan of uploads) + moderation queue                                             | done                                                                           |
| Uploads: magic-byte sniffing, sharp re-encode to WebP/AVIF variants, blur placeholder                                          | done                                                                           |
| Editors: live preview, DeepL translation (`DEEPL_API_KEY`), a poster image per language                                        | done                                                                           |
| Revalidation webhooks (signed, retried ~24 h via pg-boss, scheduled at publish/unpublish)                                      | done                                                                           |
| SDK `@kapi/bonplan-sdk` (connection link, promotions + page layout, articles, Next.js tags, `mergeSections`, webhook verifier) | done                                                                           |
| Importers: Diwa posters, Zener cards, Bonici, atogo (`tools/importers`)                                                        | written; Diwa and Zener run against dev, Bonici and atogo need their databases |
| Connecting the consumer sites (rollout steps 2–3 on the sites themselves)                                                      | code in place on every site, see "Consumer sites"; not deployed                |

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

- Admin: http://localhost:4100/admin/ (2FA is optional, turned on per user in Mon compte; set
  `ADMIN_TOTP_REQUIRED=true` to make it mandatory for super admins)
- API docs: http://localhost:4100/docs, spec at `/v1/openapi.json`
- Health: `/healthz` (liveness), `/readyz` (DB, Valkey, S3, ClamAV when configured)
- MinIO console: http://localhost:9111, Mailpit: http://localhost:8035

For admin UI work with hot reload, run `pnpm dev:admin` too and open http://localhost:4101/admin/
(it proxies `/v1` to the API).

### Ports

API 4100, admin dev 4101, Postgres **5545**, Valkey **6290** (`BONPLAN_VALKEY_PORT`), MinIO 9110/9111, Mailpit 8035/1035.
Postgres moved from the planned 5441 because Windows reserves 5433–5532 on this machine
(`netsh interface ipv4 show excludedportrange protocol=tcp`). Override with `BONPLAN_PG_PORT`.

## Commands

| Command                       | What it does                                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------- |
| `pnpm test`                   | API tests (Vitest + Testcontainers: real Postgres 18 and MinIO, Docker required) and SDK tests |
| `pnpm typecheck`              | `tsc --noEmit` in every package                                                                |
| `pnpm lint` / `pnpm lint:fix` | Biome                                                                                          |
| `pnpm db:generate`            | new SQL migration from the Drizzle schema (review it, then commit)                             |
| `pnpm sdk:generate`           | dump the OpenAPI spec and regenerate the SDK types                                             |
| `pnpm build`                  | build the admin SPA and the SDK                                                                |

## Importing the existing sites (one-shot)

Run after `pnpm db:seed`, from the repo root. Every importer is idempotent (`legacy_ids` records old → new ids, also
for redirects) and supports `--dry-run`.

```bash
node --env-file=.env tools/importers/static-promotions.ts --diwa "../Diwa Industries/web"
```

```bash
node --env-file=.env tools/importers/zener.ts --zener ../Zener/kbs/kbs
```

```bash
node --env-file=.env tools/importers/bonici.ts --db <bonici DATABASE_URL> --uploads <Bonici UPLOAD_DIR>
```

```bash
node --env-file=.env tools/importers/atogo.ts --db <atogo DATABASE_URL> --storage <atogo STORAGE_DIR>
```

Both import news only. Their tenders stay in the sites' own databases, since the API no longer has tenders.

`static-promotions.ts` places the shared ZenCard posters and the "Excel RH" card on every promotions site; re-run it
after adding a site (`--sites` lists them) and it only adds the missing placements.

## Consumer sites

Each site reads its Bon Plan content from the API and keeps its own local content as a fallback: with the variables
below unset, or the API down, the page shows what it showed before. Vite sites use `VITE_`-prefixed names and read
from the browser (their origin must be in the site's allowlist); Next.js and Django sites read on the server.

| Site (slug)                      | Repo / page                                                      | Reads      | Variables                 |
| -------------------------------- | ---------------------------------------------------------------- | ---------- | ------------------------- |
| Kapi Consult (`kapi`)            | `New Website/Kapiconsult/frontend`, `pages/BonsPlansPage.jsx`    | promotions | `VITE_BONPLAN_*`          |
| OSEOR (`oseor`)                  | `OSEOR-SITE-/oseor-react`, `pages/BonPlan.jsx`                   | promotions | `VITE_BONPLAN_*`          |
| PGS (`pgs`)                      | `PGS`, `pages/BonPlan.tsx`                                       | promotions | `VITE_BONPLAN_*`          |
| PLS (`pls`)                      | `PLS`, `main.jsx` → `BonPlanPage`                                | promotions | `VITE_BONPLAN_*`          |
| TRFS (`trfs`)                    | `TRFS`, `pages/BonPlan.jsx`                                      | promotions | `VITE_BONPLAN_*`          |
| Zener (`zener`)                  | `Zener/Reference/Zener/frontend`, `pages/BonPlan.jsx`            | promotions | `VITE_BONPLAN_*`          |
| Zener (`zener`)                  | `Zener/kbs/kbs/frontend`, `nos-solutions/[segment]` (bons-plans) | cards      | `BONPLAN_*`               |
| Daba (`daba`)                    | `daba/daba/frontend` (XB19/daba), `pages/Deals.jsx`              | promotions | `BONPLAN_URL` (build arg) |
| Diwa (`diwa`)                    | `Diwa Industries/web`, `[locale]/bons-plans`                     | promotions | `BONPLAN_*`               |
| JCEM (`jcem`)                    | `JCEMTOGO`, `client/views.py` → `bon_plan`                       | promotions | `BONPLAN_*`               |
| Diwa International (`diwa-intl`) | `Diwa International/diwa-frontend`, `pages/BonsPlansPage.tsx`    | promotions | `VITE_BONPLAN_*`          |
| Bonici (`bonici`)                | `Bonici/web`, `(site)/bon-plan/actualites`                       | news       | `BONPLAN_*`, after import |
| atogo (`atogo`)                  | `atogo-site`, `api/public/news`                                  | news       | `BONPLAN_*`, after import |

**One setting per site:** `BONPLAN_URL` (`VITE_BONPLAN_URL` for Vite sites), the connection link generated in the
admin (Sites → the site → Connexion du site; the old `BONPLAN_API_URL`/`KEY`/`SITE` trio still works). Entering the
website's address there authorises it. The page layout (texts per language, ZenCard button, counter, tip cards,
3 or 4 columns) is set in Sites → the site → Page Bons Plans, with a live preview, and comes with the promotions
(`page` in the list response). Bonici and atogo also have a "Bons plans" page now (their Appels d'offre were
removed); their news keep reading their own database while their Articles module is off in the admin; switch it on
after importing their news. For local development, this creates a key per site and allows the dev origins:

```bash
cd apps/api && node --env-file=../../.env src/scripts/dev-site-keys.ts --out keys.json kapi=http://localhost:5175 diwa=
```

## Online demo (Vercel)

A read-only demo of the admin runs at https://bonplan-admin-demo.vercel.app, with no backend. It is
the same UI built with `VITE_DEMO=true`, serving a snapshot of real data (`apps/admin/src/demo/`).
Any login works, and saving shows "Démo : non enregistré". Normal builds contain none of this.

To refresh the data and redeploy (Vercel CLI signed in):

```bash
cd apps/api && node --env-file=../../.env src/scripts/demo-snapshot.ts
```

```bash
cd apps/admin && node scripts/deploy-demo.mjs
```

## Layout

```
apps/api/            Fastify 5 server (runs TypeScript directly on Node 24, no build step)
  src/modules/<key>/ one folder per module: manifest, schema, routes
  src/plugins/access.ts  deny-by-default authz from each route's `config.access`
  src/routes/ingest/ secret-key ingestion API
  src/services/      shared content rules (scoping, placements), webhooks, module state
  drizzle/           SQL migrations (committed)
  test/              authz sweep over every route, plus feature tests
apps/admin/          Vite + React SPA in French, served by the API at /admin
packages/contracts/  zod schemas shared by api and admin; source of the OpenAPI spec
packages/sdk/        @kapi/bonplan-sdk
tools/importers/     one-shot migration scripts, one per source site
docker/              compose.yml (dev services), Dockerfile (API + admin)
```

## Adding a module

1. Create `apps/api/src/modules/<key>/manifest.ts` with `defineModule({...})` and list it in `modules/index.ts`.
2. Add its tables in `modules/<key>/schema.ts`, export them from `db/schema/index.ts`, run `pnpm db:generate`.
3. Add `publicRoutes` (declare `access: { kind: 'public', module: '<key>' }` so they 404 where the module is off) and `adminRoutes`. The authz sweep in `test/authz.test.ts` covers new routes automatically.
4. Add admin pages under `apps/admin/src/modules/<key>/`, then run `pnpm sdk:generate` and add SDK methods.

The module then appears on the admin "Modules" page with a settings form generated from its `settingsSchema`.
