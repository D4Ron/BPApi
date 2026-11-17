import type { FastifyRequest } from 'fastify';
import type { Db, Tx } from '../db/client.ts';
import { auditLog } from '../db/schema/core.ts';

export type AuditInput = {
  action: string;
  targetType?: string;
  targetId?: string;
  siteId?: string | null;
  details?: Record<string, unknown>;
};

/** Every mutating admin action, module toggle and private download goes through here. */
export async function audit(db: Db | Tx, req: FastifyRequest, input: AuditInput) {
  const actor = req.actor;
  await db.insert(auditLog).values({
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    siteId: input.siteId ?? null,
    details: input.details ?? {},
    actorUserId: actor?.kind === 'user' ? actor.user.id : null,
    actorKeyId: actor?.kind === 'key' ? actor.key.id : null,
    ipHash: req.ipHash,
  });
}
