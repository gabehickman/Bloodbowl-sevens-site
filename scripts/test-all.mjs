#!/usr/bin/env node
// Full test run: type check, rules/API tests (including the season-long acceptance test) with a
// coverage floor, production build, and a browser click-through of every screen and button on a
// throwaway database.
//
//   npm run test:full                  everything
//   npm run test:full -- --no-browser  skip the browser click-through
//
// Works on Windows, macOS and Linux, and inside the Docker dev container:
//   docker compose exec dev npm run test:full
// It never touches your league database: the browser step uses a temporary one.
// The browser step needs Playwright with Chromium (npm i -D playwright && npx playwright install chromium);
// without it that step is skipped and the rest still runs.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const port = Number(process.env.TEST_PORT ?? 3999);
const results = [];

const bin = (pkg, name) => {
  const dir = path.dirname(require.resolve(`${pkg}/package.json`, { paths: [root] }));
  const b = require(path.join(dir, 'package.json')).bin;
  return path.join(dir, typeof b === 'string' ? b : b[name ?? pkg]);
};

function run(label, file, argv, { env = {}, capture = false } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    console.log(`\n━━ ${label} ━━`);
    const child = spawn(process.execPath, [file, ...argv], { cwd: root, env: { ...process.env, ...env }, stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit' });
    let out = '';
    if (capture) child.stdout.on('data', (d) => { out += d; process.stdout.write(d); });
    child.on('close', (code) => resolve({ code, out, secs: (Date.now() - started) / 1000 }));
  });
}
const record = (step, status, secs, note = '') => results.push({ step, status, secs, note });

// 1–3: type check, tests (with the coverage floor from vitest.config.ts), build
let coverage = true;
try { require.resolve('@vitest/coverage-v8', { paths: [root] }); } catch { coverage = false; }
const testLabel = 'Rules, API and acceptance tests + coverage floor';
const steps = [
  ['Type check', bin('typescript', 'tsc'), ['--noEmit', '-p', '.']],
  [testLabel, bin('vitest'), coverage ? ['run', '--coverage'] : ['run']],
  ['Production build', bin('vite'), ['build']],
];
for (const [label, file, argv] of steps) {
  const r = await run(label, file, argv, { capture: label === testLabel });
  let note = '';
  if (label === testLabel) {
    const tests = /Tests\s+(.+)/.exec(r.out)?.[1]?.trim();
    const pct = (k) => new RegExp(`${k}\\s*:\\s*([\\d.]+%)`).exec(r.out)?.[1];
    note = [tests && `tests: ${tests}`, coverage ? `coverage: statements ${pct('Statements')}, branches ${pct('Branches')}, functions ${pct('Functions')}, lines ${pct('Lines')}`
      : 'coverage NOT checked: @vitest/coverage-v8 is missing, run npm install'].filter(Boolean).join('\n      ');
    if (/ERROR: Coverage for .* does not meet/.test(r.out)) note += '\n      coverage fell below the floor in vitest.config.ts';
  }
  record(label, r.code === 0 && (coverage || label !== testLabel) ? 'PASS' : 'FAIL', r.secs, note);
}

// 4: browser click-through against a fresh server
const label = 'Browser click-through (every screen, desktop and phone)';
let playwright = true;
try { require.resolve('playwright', { paths: [root] }); } catch { try { require.resolve('playwright'); } catch { playwright = false; } }
if (args.has('--no-browser')) record(label, 'SKIP', 0, 'skipped with --no-browser');
else if (!playwright) record(label, 'SKIP', 0, 'Playwright is not installed here');
else if (results.some((r) => r.status === 'FAIL' && r.step === 'Production build')) record(label, 'SKIP', 0, 'the build failed');
else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb7-e2e-'));
  const shots = path.join(root, 'e2e-shots') + path.sep;
  fs.rmSync(shots, { recursive: true, force: true });
  const server = spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts'], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port), DB_PATH: path.join(tmp, 'e2e.db'), INSECURE_COOKIES: '1', INVITE_CODE: '', DISCORD_DRY_RUN: '1' },
  });
  let serverLog = '';
  server.stdout.on('data', (d) => { serverLog += d; });
  server.stderr.on('data', (d) => { serverLog += d; });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    await new Promise((r) => setTimeout(r, 500));
    up = await fetch(`http://localhost:${port}/api/auth/status`).then((r) => r.ok, () => false);
  }
  if (!up) {
    record(label, 'FAIL', 0, `the test server did not start on port ${port} (set TEST_PORT to use another):\n${serverLog}`);
  } else {
    const r = await run(label, path.join(root, 'scripts/e2e.cjs'), [], { env: { BASE: `http://localhost:${port}`, SHOTS: shots }, capture: true });
    let note = `screenshots in ${path.relative(root, shots)}`;
    const json = r.out.slice(r.out.indexOf('{'));
    try {
      const rep = JSON.parse(json);
      note = `${rep.visited.length} screens, ${rep.errors.length} problems, ${rep.overflow.length} layout overflows, ${rep.refusalsSeen ?? 0} refusals shown on screen; ${note}`;
      for (const e of rep.errors.slice(0, 10)) note += `\n        - ${e}`;
    } catch { /* the script failed before printing its report */ }
    record(label, r.code === 0 ? 'PASS' : 'FAIL', r.secs, note);
  }
  server.kill();
  await new Promise((r) => server.once('close', r));
  fs.rmSync(tmp, { recursive: true, force: true });
}

// summary
console.log('\n══════════════════ Summary ══════════════════');
for (const r of results) console.log(`${r.status.padEnd(4)}  ${r.step}${r.secs ? ` (${r.secs.toFixed(1)}s)` : ''}${r.note ? `\n      ${r.note}` : ''}`);
const failed = results.filter((r) => r.status === 'FAIL').length;
console.log(failed ? `\n${failed} step(s) failed.` : '\nAll steps passed.');
process.exit(failed ? 1 : 0);
