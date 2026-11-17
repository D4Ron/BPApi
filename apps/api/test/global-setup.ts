/** Starts Postgres 18 and MinIO in Docker (Testcontainers), migrates, creates buckets. */
import { MinioContainer, type StartedMinioContainer } from '@testcontainers/minio';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { loadConfig } from '../src/config.ts';
import { createDb, runMigrations } from '../src/db/client.ts';
import { Storage } from '../src/lib/storage.ts';

export const PG_IMAGE = 'postgres:18-alpine';
export const MINIO_IMAGE = 'pgsty/minio:RELEASE.2026-08-04T00-00-00Z';

let pg: StartedPostgreSqlContainer | undefined;
let minio: StartedMinioContainer | undefined;

declare module 'vitest' {
  export interface ProvidedContext {
    testEnv: Record<string, string>;
  }
}

export async function setup(project: TestProject) {
  [pg, minio] = await Promise.all([
    new PostgreSqlContainer(PG_IMAGE).start(),
    new MinioContainer(MINIO_IMAGE).withUsername('bonplan').withPassword('bonplan-test-secret').start(),
  ]);
  const s3 = minio.getConnectionUrl();
  const env: Record<string, string> = {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: pg.getConnectionUri(),
    S3_ENDPOINT: s3,
    S3_ACCESS_KEY_ID: 'bonplan',
    S3_SECRET_ACCESS_KEY: 'bonplan-test-secret',
    S3_BUCKET_PUBLIC: 'bonplan-public',
    S3_BUCKET_PRIVATE: 'bonplan-private',
    PUBLIC_ASSET_BASE_URL: `${s3}/bonplan-public`,
    APP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    IP_HASH_SALT: 'test-salt-test-salt',
    COOKIE_SECURE: 'false',
    JOBS_ENABLED: 'false',
  };
  const config = loadConfig(env);
  const { db, pool } = createDb(config.DATABASE_URL, 1);
  await runMigrations(db);
  await pool.end();
  await new Storage(config).ensureBuckets();
  project.provide('testEnv', env);
}

export async function teardown() {
  await Promise.all([pg?.stop(), minio?.stop()]);
}
