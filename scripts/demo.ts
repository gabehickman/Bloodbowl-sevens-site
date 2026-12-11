/**
 * A demo league to click around in, kept apart from your real one.
 *
 *   npm run demo              build the demo league (first time) and open it on http://localhost:3001
 *   npm run demo -- --reset   throw the demo away and build it again from scratch
 *
 * In Docker: docker compose exec dev npm run demo
 * The demo lives in data/demo.db. Your league (data/league.db) is never touched.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { openDb } from '../src/server/db.ts';
import { createApp } from '../src/server/app.ts';
import { seedDemo, DEMO_COACHES, DEMO_PIN } from './demo-data.ts';

const root = path.resolve(import.meta.dirname, '..');
const file = path.resolve(root, process.env.DEMO_DB ?? 'data/demo.db');
const port = Number(process.env.DEMO_PORT ?? 3001);
const reset = process.argv.includes('--reset');

if (path.resolve(file) === path.resolve(root, 'data/league.db')) {
  console.error('DEMO_DB points at your real league. Pick another file.');
  process.exit(1);
}

const remove = () => { for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true }); };

if (reset || !fs.existsSync(file)) {
  remove();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  console.log('Building the demo league…');
  const tmp = `${file}.building`;
  for (const f of [tmp, `${tmp}-wal`, `${tmp}-shm`]) fs.rmSync(f, { force: true });
  const db = openDb(tmp);
  const server = createApp(db).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const summary = await seedDemo(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, (s) => console.log(`  ${s}`));
    fs.writeFileSync(`${file}.json`, JSON.stringify(summary, null, 2));
  } catch (e) {
    console.error(`Could not build the demo: ${(e as Error).message}`);
    process.exit(1);
  } finally {
    server.closeAllConnections();
    server.close();
    db.close();
  }
  for (const f of [`${tmp}-wal`, `${tmp}-shm`]) fs.rmSync(f, { force: true });
  fs.renameSync(tmp, file);
} else {
  console.log(`Using the existing demo league in ${path.relative(root, file)} (add -- --reset to start it again).`);
}

// the demo is served from the built pages, like the production site
console.log('Building the pages…');
const require = createRequire(import.meta.url);
const vite = path.join(path.dirname(require.resolve('vite/package.json')), 'bin/vite.js');
const build = spawnSync(process.execPath, [vite, 'build', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);

const summary = JSON.parse(fs.readFileSync(`${file}.json`, 'utf8')) as Awaited<ReturnType<typeof seedDemo>>;
console.log(`
Demo league on http://localhost:${port}
  Coaches: ${DEMO_COACHES.join(', ')}. Every PIN is ${DEMO_PIN}. Morgan is the commissioner.
${summary.competitions.map((c) => `  ${c.name}: ${c.state}`).join('\n')}
  Friendly on the pitch: http://localhost:${port}/matches/${summary.boardMatchId}/board (Morgan vs Alex, Alex to move)
Changes you make stay until you run it with -- --reset. Ctrl+C to stop.
`);

const child = spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: 'production', INSECURE_COOKIES: '1', PORT: String(port), DB_PATH: file, INVITE_CODE: '', DISCORD_DRY_RUN: '1' },
});
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
