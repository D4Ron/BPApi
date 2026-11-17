import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * Public reads: weak ETag over the payload, 304 on match, and a short shared cache window.
 * Returns true when a 304 was sent (the caller must then return the reply).
 */
export function applyPublicCache(req: FastifyRequest, reply: FastifyReply, payload: unknown): boolean {
  const etag = `W/"${createHash('sha1').update(JSON.stringify(payload)).digest('base64url')}"`;
  reply.header('ETag', etag);
  reply.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=600');
  reply.header('Vary', 'Origin, X-BonPlan-Key, Accept-Language');
  const inm = req.headers['if-none-match'];
  if (inm?.split(',').some((t) => t.trim() === etag)) {
    reply.code(304).send();
    return true;
  }
  return false;
}
