import { Admin } from '@kapi/bonplan-contracts';
import { and, desc, eq, lt, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { auditLog, users } from '../../db/schema/core.ts';
import { iso } from '../../lib/dates.ts';

const auditRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.ctx;
  app.get(
    '/audit',
    {
      config: { access: { kind: 'admin', role: 'super_admin' } },
      schema: {
        tags: ['admin'],
        summary: "Journal d'audit",
        querystring: Admin.AuditQuery,
        response: { 200: Admin.AuditList },
      },
    },
    async (req) => {
      const { before, action, limit } = req.query;
      const where: SQL[] = [];
      if (before) where.push(lt(auditLog.at, new Date(before)));
      if (action) where.push(eq(auditLog.action, action));
      const rows = await db
        .select({ a: auditLog, email: users.email })
        .from(auditLog)
        .leftJoin(users, eq(users.id, auditLog.actorUserId))
        .where(where.length ? and(...where) : undefined)
        .orderBy(desc(auditLog.at), desc(auditLog.id))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      return {
        items: page.map(({ a, email }) => ({
          id: a.id,
          at: iso(a.at),
          actorUserId: a.actorUserId,
          actorEmail: email,
          actorKeyId: a.actorKeyId,
          action: a.action,
          targetType: a.targetType,
          targetId: a.targetId,
          siteId: a.siteId,
          details: a.details,
        })),
        nextBefore: rows.length > limit ? iso(page[page.length - 1]!.a.at) : null,
      };
    },
  );
};
export default auditRoutes;
