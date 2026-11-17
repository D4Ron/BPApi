import { Admin } from '@kapi/bonplan-contracts';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { assets } from '../../db/schema/core.ts';
import { audit } from '../../lib/audit.ts';
import { iso } from '../../lib/dates.ts';
import { AppError, notFound } from '../../lib/errors.ts';
import type { Storage } from '../../lib/storage.ts';
import { processUpload, safeOriginalName } from '../../lib/uploads.ts';
import { currentUser } from '../../plugins/access.ts';

export type AssetRow = typeof assets.$inferSelect;

export function toAdminAsset(a: AssetRow, storage: Storage) {
  return {
    id: a.id,
    bucket: a.bucket,
    mime: a.mime,
    size: a.size,
    originalName: a.originalName,
    width: a.width,
    height: a.height,
    placeholder: a.placeholder,
    variants: a.variants.map((v) => ({
      format: v.format,
      width: v.width,
      height: v.height,
      url: storage.publicUrl(v.key),
    })),
    url: a.bucket === 'public' ? storage.publicUrl(a.key) : null,
    scanStatus: a.scanStatus,
    createdAt: iso(a.createdAt),
  };
}

const assetRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage, config } = app.ctx;
  const tags = ['admin'];

  app.post(
    '/assets',
    {
      config: { access: { kind: 'admin' }, rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags,
        summary: 'Téléverser une image (WebP/AVIF générés) ou un PDF — multipart, champ « file »',
        consumes: ['multipart/form-data'],
        response: { 200: Admin.AdminAsset },
      },
    },
    async (req) => {
      const user = currentUser(req);
      if (!req.isMultipart()) throw new AppError(415, 'unsupported_media_type');
      const file = await req.file();
      if (file?.fieldname !== 'file') {
        throw new AppError(400, 'validation_failed', { errors: [{ path: 'body.file', message: 'fichier requis' }] });
      }
      const buf = await file.toBuffer();
      const originalName = safeOriginalName(file.filename);
      const out = await processUpload(buf, originalName, {
        imageBytes: config.UPLOAD_MAX_IMAGE_MB * 1024 * 1024,
        documentBytes: config.UPLOAD_MAX_DOCUMENT_MB * 1024 * 1024,
      });
      const objects = out.kind === 'image' ? out.variants : [{ key: out.main.key, body: out.main.body }];
      for (const o of objects) {
        await storage.put('public', o.key, o.body, out.kind === 'image' ? `image/${o.key.split('.').pop()}` : out.mime);
      }
      const [row] = await db
        .insert(assets)
        .values({
          bucket: 'public',
          key: out.main.key,
          originalName,
          mime: out.mime,
          size: out.size,
          sha256: out.sha256,
          width: out.width,
          height: out.height,
          placeholder: out.placeholder,
          variants: out.variants.map(({ body: _b, ...v }) => v),
          // Central-team uploads are not AV-scanned; ingestion and future public uploads are.
          scanStatus: 'skipped',
          uploadedByUserId: user.id,
        })
        .returning();
      await audit(db, req, {
        action: 'asset.upload',
        targetType: 'asset',
        targetId: row!.id,
        details: { mime: out.mime, size: out.size },
      });
      return toAdminAsset(row!, storage);
    },
  );

  app.get(
    '/assets/:id',
    {
      config: { access: { kind: 'admin' } },
      schema: { tags, params: Admin.IdParams, response: { 200: Admin.AdminAsset } },
    },
    async (req) => {
      const [row] = await db.select().from(assets).where(eq(assets.id, req.params.id));
      // Private files (future tender responses) are never exposed through this route.
      if (!row || row.deletedAt || row.bucket !== 'public') throw notFound();
      return toAdminAsset(row, storage);
    },
  );
};
export default assetRoutes;
