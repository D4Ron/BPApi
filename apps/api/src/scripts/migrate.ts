import { createDb, runMigrations } from '../db/client.ts';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const { db, pool } = createDb(url, 1);
await runMigrations(db);
await pool.end();
console.log('migrations applied');
