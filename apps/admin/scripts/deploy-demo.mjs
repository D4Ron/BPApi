/**
 * Builds the demo (no backend, data from src/demo/snapshot.json) and deploys it to Vercel as the
 * project `bonplan-admin-demo`. Refresh the data first with:
 *   (apps/api) node --env-file=../../.env src/scripts/demo-snapshot.ts
 * Needs the Vercel CLI, signed in (`vercel login`).
 */
import { execSync } from 'node:child_process';
import { copyFileSync, rmSync, writeFileSync } from 'node:fs';

const run = (cmd, cwd = '.') => execSync(cmd, { stdio: 'inherit', cwd });

run('node node_modules/vite/bin/vite.js build --mode demo --base / --outDir dist-demo');
copyFileSync('vercel.demo.json', 'dist-demo/vercel.json');
// Only the static files go up: never the link's token file or the project metadata.
writeFileSync('dist-demo/.vercelignore', '.env*\n.vercel\n.gitignore\n');
run('vercel link --yes --project bonplan-admin-demo', 'dist-demo');
rmSync('dist-demo/.env.local', { force: true });
run('vercel deploy --prod --yes', 'dist-demo');
