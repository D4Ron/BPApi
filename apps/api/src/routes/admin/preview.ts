/**
 * Live preview for the editors: renders Markdown exactly as the public API will (markdown-it without
 * raw HTML, then the sanitize-html allowlist), so what the editor shows is what the sites receive.
 */
import { Admin } from '@kapi/bonplan-contracts';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { renderMarkdown } from '../../lib/markdown.ts';

const preview: FastifyPluginAsyncZod = async (app) => {
  app.post(
    '/preview/markdown',
    {
      config: { access: { kind: 'admin' }, rateLimit: { max: 120, timeWindow: '1 minute' } },
      bodyLimit: 128 * 1024,
      schema: {
        tags: ['admin'],
        summary: 'Aperçu du rendu Markdown (identique à l’API publique)',
        body: Admin.MarkdownPreviewBody,
        response: { 200: Admin.MarkdownPreview },
      },
    },
    async (req) => ({ html: renderMarkdown(req.body.markdown) ?? '' }),
  );
};
export default preview;
