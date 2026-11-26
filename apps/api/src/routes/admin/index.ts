import type { FastifyPluginAsync } from 'fastify';
import assets from './assets.ts';
import audit from './audit.ts';
import auth from './auth.ts';
import keys from './keys.ts';
import modules from './modules.ts';
import preview from './preview.ts';
import sections from './sections.ts';
import sites from './sites.ts';
import translate from './translate.ts';
import users from './users.ts';

/** Core admin API. Module admin routes are registered by their manifests (see app.ts). */
const adminRoutes: FastifyPluginAsync = async (app) => {
  for (const r of [auth, sites, users, keys, sections, modules, assets, audit, preview, translate])
    await app.register(r);
};
export default adminRoutes;
