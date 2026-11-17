/** Writes the OpenAPI document without a database or network (used to generate the SDK types). */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildApp } from '../app.ts';
import { loadConfig } from '../config.ts';

const out = resolve(process.argv[2] ?? 'openapi.json');
const config = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://unused:unused@127.0.0.1:1/unused',
  S3_ACCESS_KEY_ID: 'unused',
  S3_SECRET_ACCESS_KEY: 'unused',
  PUBLIC_ASSET_BASE_URL: 'http://localhost/assets',
  APP_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  IP_HASH_SALT: 'openapi-dump-only-salt',
});
const app = await buildApp({ config, logger: false });
await app.ready();
writeFileSync(out, `${JSON.stringify(app.swagger(), null, 2)}\n`);
await app.close();
console.log(`wrote ${out}`);
