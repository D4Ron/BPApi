/**
 * Verifies `BonPlan-Signature: t=<unix>,v1=<hex hmac_sha256(secret, t + "." + rawBody)>`.
 * Uses Web Crypto, so it runs in Node 18+, Next.js route handlers and edge runtimes.
 *
 *   const ok = await verifyBonPlanSignature({
 *     secret: process.env.BONPLAN_WEBHOOK_SECRET!,
 *     header: req.headers.get('bonplan-signature'),
 *     rawBody: await req.text(), // the exact bytes, before JSON.parse
 *   });
 */
export type VerifyOptions = {
  secret: string;
  header: string | null | undefined;
  rawBody: string;
  /** Reject signatures older (or further in the future) than this. Default 300 s. */
  toleranceSeconds?: number;
  /** Override "now" (unix seconds), for tests. */
  now?: number;
};

export async function verifyBonPlanSignature(opts: VerifyOptions): Promise<boolean> {
  const { secret, header, rawBody, toleranceSeconds = 300 } = opts;
  if (!header) return false;
  const parts: Record<string, string> = {};
  for (const p of header.split(',')) {
    const i = p.indexOf('=');
    if (i > 0) parts[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  }
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isInteger(t) || !v1 || !/^[0-9a-f]{64}$/.test(v1)) return false;
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > toleranceSeconds) return false;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${rawBody}`)));
  const expected = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
  // Constant-time comparison (both are 64 hex chars here).
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ v1.charCodeAt(i);
  return diff === 0;
}

export type BonPlanWebhookPayload = {
  event: 'content.published' | 'content.updated' | 'content.unpublished';
  site: string;
  type: 'promotion' | 'article' | 'tender';
  ids: string[];
  /** Pass each to Next.js `revalidateTag`. */
  tags: string[];
};
