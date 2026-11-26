# Consuming the Bon Plan API from a site

Connecting a site takes two steps in the admin, Sites → the site → **Connexion du site**:

1. **Authorise the website's address** (e.g. `https://www.diwa-industries.tg`). Calls from a browser must
   come from an authorised address; server-side calls (Next.js server components, Django, PHP) send no
   `Origin` and are accepted.
2. **Generate the connection link** and paste it into the site's configuration as its only setting:
   `BONPLAN_URL` (Next.js, Django, PHP) or `VITE_BONPLAN_URL` (React/Vite). It looks like
   `https://<api>/v1/sites/<site>?key=pk_live_…`: the API address, the site, and its publishable key,
   which is read-only and safe in a browser.

The page's layout is also set in the admin (Sites → the site → **Page Bons Plans**): texts per
language, the ZenCard button, the counter, the tip cards and 3 or 4 columns. It comes with every
promotions list as `page`; a site applies it in its own design, and a text left empty (`null`) means
"keep the site's own text".

## Endpoints (v1)

All under `/v1/sites/{site}`, header `X-BonPlan-Key`, optional `?locale=` (falls back to the
site's default language). Responses carry `ETag` and `Cache-Control: public, max-age=60, stale-while-revalidate=600`.

| Route                                                     | Returns                                                                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `GET /v1/sites/{site}`                                    | languages, `routeBase`, and `modules: { [key]: { enabled, publicSettings } }`                     |
| `GET /v1/sites/{site}/sections`                           | visible sections in order: `{ slug, type, title, position, href, external }`                      |
| `GET /v1/sites/{site}/promotions?section=&cursor=&limit=` | visible promotions, pinned first; `nextCursor` for the next page; `page` (the layout)             |
| `GET /v1/sites/{site}/articles?section=&cursor=&limit=`   | visible articles (summaries, no body)                                                             |
| `GET /v1/sites/{site}/articles/{slug}`                    | one article with `bodyMd` and sanitised `bodyHtml`; a slug from any of the site's languages works |

Errors are RFC 9457 `application/problem+json` with a stable `code` and a French `detail`
(`?locale=en` for English). A module that is off for the site answers 404.

## Next.js (App Router)

```ts
// lib/bonplan.ts
import { createBonPlanClient, withFallback } from '@kapi/bonplan-sdk';
import localPromotions from '@/data/bons-plans.json'; // the current local data, kept during rollout

export const bonplan = createBonPlanClient({
  link: process.env.BONPLAN_URL!, // the connection link from the admin
  next: { revalidate: 3600 }, // webhooks revalidate sooner, see below
});

// The page must never break if the API is down (CLAUDE.md §7).
export const getPromotions = (locale: string) =>
  withFallback(() => bonplan.listPromotions({ locale }), { items: localPromotions, page: null });
// r.page: { showCounter, showZencardButton, showCards, columns, texts: { heroTitle, … } }
```

Build the menu from the API's sections plus the site's own entries:

```ts
import { mergeSections } from '@kapi/bonplan-sdk';
const { items } = await bonplan.getSections({ locale });
const menu = mergeSections(items, [{ slug: 'carriere', title: 'Carrière', href: '/carriere', position: 50 }]);
```

Images: `image.variants` lists WebP and AVIF widths (480/960/1600 and the original, capped at 2400),
`image.placeholder` is a tiny base64 WebP for `placeholder="blur"`.

### Revalidation webhook

In the admin, set the site's webhook URL and generate a secret (shown once). The API then POSTs
`{ event, site, type, ids, tags }` on every publish, update and unpublish, including when a
scheduled `publishAt`/`unpublishAt` passes. Failed deliveries are retried for about 24 hours.

```ts
// app/api/bonplan/revalidate/route.ts
import { revalidateTag } from 'next/cache';
import { verifyBonPlanSignature, type BonPlanWebhookPayload } from '@kapi/bonplan-sdk/webhooks';

export async function POST(req: Request) {
  const rawBody = await req.text();
  const ok = await verifyBonPlanSignature({
    secret: process.env.BONPLAN_WEBHOOK_SECRET!,
    header: req.headers.get('bonplan-signature'),
    rawBody,
  });
  if (!ok) return new Response('invalid signature', { status: 401 });
  const payload = JSON.parse(rawBody) as BonPlanWebhookPayload;
  for (const tag of payload.tags) revalidateTag(tag);
  return new Response(null, { status: 204 });
}
```

The SDK tags every fetch with `bonplan:<site>` and `bonplan:<site>:<type>s`, which are in `payload.tags`.

## React SPA (Daba)

Use the same client in the browser with the publishable key; add the site's origin to the allowlist.
Wrap calls in `withFallback` so the page shows its empty state if the API is unreachable.

## PHP (Zener back-office, KBS)

```php
// BONPLAN_URL = the connection link from the admin: https://<api>/v1/sites/zener?key=pk_live_…
$link = parse_url(env('BONPLAN_URL'));
parse_str($link['query'] ?? '', $q);
$res = Http::withHeaders(['X-BonPlan-Key' => $q['key'] ?? ''])
    ->timeout(8)
    ->get("{$link['scheme']}://{$link['host']}" . (isset($link['port']) ? ":{$link['port']}" : '') . $link['path'] . '/promotions', ['locale' => 'fr']);
$promotions = $res->successful() ? $res->json('items') : [];
$layout = $res->successful() ? $res->json('page') : null;
```

Webhook signature check:

```php
function bonplan_verify(string $secret, ?string $header, string $rawBody, int $tolerance = 300): bool {
    if (!$header || !preg_match('/^t=(\d+),v1=([0-9a-f]{64})$/', $header, $m)) return false;
    if (abs(time() - (int) $m[1]) > $tolerance) return false;
    $expected = hash_hmac('sha256', $m[1] . '.' . $rawBody, $secret);
    return hash_equals($expected, $m[2]);
}
// $ok = bonplan_verify(env('BONPLAN_WEBHOOK_SECRET'), $request->header('BonPlan-Signature'), $request->getContent());
```

## Ingestion (partner sites, server to server)

For a site or group company that wants to push its own news. Ask the central team for a **secret
key** (`sk_live_…`, scopes `articles:write` and `assets:write`). Never use it from a browser: a
request with an `Origin` header is refused.

1. Upload the cover image first (remote URLs are never fetched). It is scanned by the antivirus,
   then re-encoded:

   ```bash
   curl -X POST https://<api>/v1/ingest/assets -H "Authorization: Bearer $BONPLAN_SK" -F "file=@cover.jpg"
   ```

2. Create the article, with your own stable id as `externalId` (or an `Idempotency-Key` header).
   Sending the same id again returns the existing article instead of creating a second one.

   ```json
   POST /v1/ingest/articles
   { "externalId": "news-2026-77", "author": "atogo", "coverAssetId": "<id from step 1>",
     "translations": [{ "locale": "fr", "title": "Nouvelle agence à Kara", "bodyMd": "Ouverture **lundi**." }] }
   ```

3. Check its status with `GET /v1/ingest/articles/{externalId}`: `in_review` until the central team
   approves it in the admin (Modération), then `published`. Sites with "publication automatique" skip
   review.

`PUT /v1/ingest/articles/{externalId}` replaces the article and sends it back to review (unless the
site auto-publishes). `DELETE` archives it. Articles are placed on the key's own site only; the
central team can add them to other sites.
