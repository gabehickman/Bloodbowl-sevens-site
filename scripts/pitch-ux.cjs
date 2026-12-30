// Usage: start a fresh server (e.g. DB_PATH=/tmp/pitch.db PORT=3124 npm start after npm run build),
// then: BASE=http://localhost:3124 node scripts/pitch-ux.cjs   (needs the playwright package and Chromium)
// UI/UX suite for the virtual pitch: drives every feature with the mouse, the keyboard shortcuts and
// touch, on laptop, desktop and phone screens, and reviews each screen as it goes: nothing spills
// off the screen, buttons are big enough to hit, text is big enough and readable against its
// background, and both coaches see each other's changes.
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');

const B = process.env.BASE ?? 'http://localhost:3124';
const S = process.env.SHOTS ?? path.resolve('pitch-shots') + '/';
fs.mkdirSync(S, { recursive: true });
const rosters = require('../src/shared/data/rosters.json').teams;

const errors = [];
const ux = []; // readability and click-target findings
let browser;
let shot = 0;

const fail = (msg) => errors.push(msg);
const check = (cond, msg) => { if (!cond) fail(msg); };

// ------------------------------------------------------------------ setting up through the API
class Api {
  constructor() { this.cookie = ''; }
  async call(method, url, body) {
    const r = await fetch(B + '/api' + url, {
      method, headers: { 'Content-Type': 'application/json', ...(this.cookie ? { Cookie: this.cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = r.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const data = await r.json().catch(() => null);
    if (r.status >= 400) throw new Error(`${method} ${url} → ${r.status} ${JSON.stringify(data)}`);
    return data;
  }
}
const pos = (rosterId, re) => rosters.find((t) => t.id === rosterId).positions.find((p) => re.test(p.name)).id;
const line = (rosterId) => rosters.find((t) => t.id === rosterId).positions.find((p) => (p.keywords ?? []).includes('Lineman')).id;
const teamBody = (name, rosterId, rulesetId, positions) => ({
  name, rosterId, rulesetId, players: positions.map((positionId) => ({ positionId })),
  veteranIndex: positions.findIndex((p) => p === line(rosterId)), rerolls: 1, apothecary: false,
  assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1,
});
const times = (n, v) => Array.from({ length: n }, () => v);

/** One signed-in API client per coach, to set things up and to check the game state the screens show. */
const API = { sol: new Api(), hana: new Api(), ari: new Api(), vic: new Api() };

async function setup() {
  const { sol, hana, ari, vic } = API;
  // Sol registers first and so is the commissioner; Hana and Ari are ordinary coaches (a commissioner
  // may move both sides on any pitch), and Vic only watches.
  await sol.call('POST', '/auth/register', { name: 'Sol', pin: '3333' });
  await hana.call('POST', '/auth/register', { name: 'Hana', pin: '1111' });
  await ari.call('POST', '/auth/register', { name: 'Ari', pin: '2222' });
  await vic.call('POST', '/auth/register', { name: 'Vic', pin: '4444' });
  const rulesets = await hana.call('GET', '/rulesets');
  const sevens = rulesets.find((r) => r.playersOnPitch === 7 && r.progression === 'spp') ?? rulesets.find((r) => r.playersOnPitch === 7);
  const elevens = rulesets.find((r) => r.playersOnPitch === 11);
  const humans = (await hana.call('POST', '/teams', teamBody('Altdorf Archers', 'human', sevens.id,
    [pos('human', /Blitzer/), pos('human', /Catcher/), pos('human', /Thrower/), ...times(4, line('human'))]))).id;
  const orcs = (await ari.call('POST', '/teams', teamBody('Iron Tusk Raiders', 'orc', sevens.id,
    [pos('orc', /Blitzer/), pos('orc', /Big Un/), pos('orc', /Thrower/), ...times(4, line('orc'))]))).id;
  const bigHumans = (await hana.call('POST', '/teams', teamBody('Reikland Elevens', 'human', elevens.id, times(11, line('human'))))).id;
  const bigOrcs = (await ari.call('POST', '/teams', teamBody('Black Crag Elevens', 'orc', elevens.id, times(11, line('orc'))))).id;
  const match = (await hana.call('POST', '/matches', { homeTeamId: humans, awayTeamId: orcs })).id;
  const bigMatch = (await hana.call('POST', '/matches', { homeTeamId: bigHumans, awayTeamId: bigOrcs })).id;
  const practice = (await hana.call('POST', '/practice', { homeTeamId: humans, awayTeamId: orcs })).id;
  // the 11-a-side match is started straight away; the Sevens one is started on the screens
  await hana.call('POST', `/boards/${bigMatch}/action`, { action: { type: 'ready', ready: true } });
  await ari.call('POST', `/boards/${bigMatch}/action`, { action: { type: 'ready', ready: true } });
  return { match, bigMatch, practice };
}

// ------------------------------------------------------------------ browser helpers
async function mk(opts, name) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => fail(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/status of 4\d\d/.test(m.text()) && fail(`${name} console: ${m.text()}`));
  return page;
}
async function login(page, name, pin) {
  await page.goto(B);
  await page.selectOption('form select', name);
  await page.fill('input[type=password]', pin);
  await page.click('button:has-text("Enter the stadium")');
  await page.waitForSelector('nav');
}
async function snap(page, name) {
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${S}${String(++shot).padStart(2, '0')}-${name}.png`, fullPage: false });
}

const { review: reviewScreen } = require('./ux-review.cjs');
const review = (page, label, opts) => reviewScreen(page, label, opts, ux);

// ------------------------------------------------------------------ checking the game state
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const board = (who, id) => API[who].call('GET', `/boards/${id}`);
/** Waits until fn() returns something truthy; reports a failure if it never does. */
async function until(fn, what, ms = 6000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    try { const v = await fn(); if (v) return v; } catch { /* not yet */ }
    await sleep(150);
  }
  // say what the screens said, if anything
  const said = [];
  for (const ctx of browser?.contexts() ?? []) for (const pg of ctx.pages()) {
    const t = await pg.locator('.board-flash').first().innerText({ timeout: 300 }).catch(() => '');
    if (t) said.push(t.replace(/\s*✕$/, ''));
  }
  fail(`Timed out: ${what}${said.length ? ` (the page said: ${said.join(' / ')})` : ''}`);
  return null;
}
const teamOf = (r, side) => (side === 'home' ? r.homeTeam : r.awayTeam);
const pieceOf = (r, side, num) => {
  const pl = teamOf(r, side).players.find((p) => p.number === num);
  return r.state.pieces.find((p) => p.side === side && p.playerId === pl?.id);
};
const numberOf = (r, piece) => teamOf(r, piece.side).players.find((p) => p.id === piece.playerId)?.number;
const inside = (r, x, y) => x >= 0 && y >= 0 && x < r.state.length && y < r.state.width;
const free = (r, x, y) => inside(r, x, y) && !r.state.pieces.some((p) => p.dugout === null && p.x === x && p.y === y);
const freeSquare = (r, nearX = 4) => {
  for (let x = nearX; x < r.state.length; x++) for (let y = 1; y < r.state.width - 1; y++) if (free(r, x, y)) return { x, y };
  return null;
};
const square = (page, x, y) => page.locator(`.sq[aria-label="Square ${x + 1}, ${y + 1}"]`);
/** Clicks (or taps) a square, scrolled to the middle of the screen so no sticky bar covers it. */
async function hit(page, x, y, how = 'click') {
  const el = square(page, x, y);
  await el.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'center' }));
  await el[how]({ force: true });
}
/** Moves the selected player: a click shows the move, a second click on the same square confirms it. */
async function moveTo(page, x, y, how = 'click') {
  await hit(page, x, y, how);
  await page.waitForSelector('.confirm-bar:has-text("Confirm move")', { timeout: 4000 });
  await hit(page, x, y, how);
}
const pieceEl = (page, side, num) => page.locator(`.piece[aria-label^="${side} #${num} "]`);
/** Selects a player by clicking them (a click on the player already selected would deselect them). */
async function pick(page, side, num) {
  const el = pieceEl(page, side, num);
  if (!(await el.getAttribute('class')).includes('selected')) await el.click();
  await page.waitForSelector(`.piece.selected[aria-label^="${side} #${num} "]`);
}
async function selectedInfo(page) {
  const label = await page.locator('.piece.selected').first().getAttribute('aria-label');
  const m = label.match(/^(home|away) #(\d+)/);
  return { side: m[1], num: m[2] };
}
const logLength = async (who, id) => (await board(who, id)).state.log.length;
const lastDice = async (who, id) => [...(await board(who, id)).state.log].reverse().find((l) => l.dice)?.dice;

/** Runs one part of the suite; a failure is reported and the rest still runs. */
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : null; // run some steps only, while fixing them
async function step(name, fn) {
  if (ONLY && !ONLY.test(name) && !/line-up: filled/.test(name)) return;
  try { await fn(); } catch (e) {
    const at = (e.stack ?? '').split('\n').find((l) => l.includes('pitch-ux.cjs:'))?.match(/pitch-ux\.cjs:(\d+)/)?.[1];
    fail(`step "${name}" failed${at ? ` (line ${at})` : ''}: ${e.message.split('\n')[0]}`);
    for (const ctx of browser.contexts()) for (const pg of ctx.pages()) await pg.screenshot({ path: `${S}FAIL-${name.replace(/\W+/g, '_')}-${Math.random().toString(36).slice(2, 5)}.png` }).catch(() => {});
  }
}
async function inView(page, locator, what) {
  const b = await locator.boundingBox();
  const vp = page.viewportSize();
  check(b && b.x >= -1 && b.y >= -1 && b.x + b.width <= vp.width + 1 && b.y + b.height <= vp.height + 1, `${what} is not fully on the screen${b ? ` (box ${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}x${Math.round(b.height)}, screen ${vp.width}x${vp.height})` : ""}`);
}

// ------------------------------------------------------------------ the run
(async () => {
  const ids = await setup();
  browser = await chromium.launch();
  const url = (id) => `${B}/matches/${id}/board`;
  const M = ids.match;

  // ---- a first look at every screen size, before anything is touched
  if (!ONLY) for (const [name, opts, touch] of [
    ['laptop', { viewport: { width: 1366, height: 768 } }, false],
    ['desktop', { viewport: { width: 1920, height: 1080 } }, false],
    ['tablet', { ...devices['iPad Mini'] }, true],
    ['phone', { ...devices['Pixel 7'] }, true],
    ['small-phone', { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true],
  ]) {
    const p = await mk(opts, name);
    await login(p, 'Hana', '1111');
    await p.goto(url(M));
    await p.waitForSelector('.pitch .piece');
    await review(p, `${name}: first look`, { touch });
    await snap(p, `${name}-first`);
    await p.context().close();
  }

  // ---- two coaches at their desks: Hana on a laptop (home), Ari on a big screen (away)
  const h = await mk({ viewport: { width: 1366, height: 768 } }, 'Hana');
  const a = await mk({ viewport: { width: 1920, height: 1080 } }, 'Ari');
  await login(h, 'Hana', '1111');
  await login(a, 'Ari', '2222');
  await h.goto(url(M));
  await a.goto(url(M));
  await h.waitForSelector('.pitch .piece');
  await a.waitForSelector('.pitch .piece');

  await step('both coaches press Start the match before the dice unlock', async () => {
    await h.waitForSelector('.start-gate');
    check(!(await h.locator('.dice-buttons button:has-text("2 Block")').count()), 'laptop: the dice work before the match has started');
    check(!(await a.locator('.start-gate button:has-text("Start without waiting")').count()), 'desktop: an ordinary coach is offered the commissioner\'s start');
    await inView(h, h.locator('.start-gate button:has-text("Start the match")'), 'laptop: the Start the match button');
    await h.click('.start-gate button:has-text("Start the match")');
    await a.waitForSelector('.sg-side.is-ready', { timeout: 6000 });
    check((await a.locator('.start-gate').innerText()).includes('Ready'), 'desktop: the away coach does not see that the home coach is ready');
    await review(a, 'desktop: waiting for the away coach');
    await snap(a, 'start-gate');
    await a.click('.start-gate button:has-text("Start the match")');
    await h.waitForSelector('.start-gate', { state: 'detached', timeout: 6000 });
    await a.waitForSelector('.start-gate', { state: 'detached', timeout: 6000 });
    await h.waitForSelector('.dice-buttons button:has-text("2 Block")');
    check(!!(await board('hana', M)).state.started, 'the match did not start after both coaches pressed Start');
  });
  // (with ONLY set the step above may be skipped: start the match anyway)
  if (!(await board('hana', M)).state.started) {
    await API.hana.call('POST', `/boards/${M}/action`, { action: { type: 'ready', ready: true } });
    await API.ari.call('POST', `/boards/${M}/action`, { action: { type: 'ready', ready: true } });
    await h.reload(); await a.reload();
    await h.waitForSelector('.pitch .piece'); await a.waitForSelector('.pitch .piece');
  }

  await step('the pitch and the dice fit the screen', async () => {
    for (const [p, n] of [[h, 'laptop'], [a, 'desktop']]) {
      const box = await p.locator('.pitch').boundingBox();
      check(box.height <= p.viewportSize().height - 20, `${n}: the pitch (${Math.round(box.height)} px) is taller than the screen`);
      check(box.width >= 0.5 * p.viewportSize().width, `${n}: the pitch uses only ${Math.round(box.width)} px of ${p.viewportSize().width}`);
    }
    const dice = await h.locator('.dice-tray').boundingBox();
    check(dice.y + 80 < 768, 'laptop: the dice are below the fold');
    // the side column stays put while the page scrolls
    await h.mouse.wheel(0, 600);
    await h.waitForTimeout(300);
    const after = await h.locator('.dice-tray').boundingBox();
    check(after.y >= -1 && after.y < 400, 'laptop: the dice scroll away with the page');
    await h.mouse.wheel(0, -2000);
  });

  await step('line-up: filled in automatically, both coaches see it', async () => {
    check(!(await h.locator('button:has-text("Fill the empty circles")').count()), 'a lined-up pitch still offers to fill empty circles');
    check(!(await h.locator('.lineup-swap[open]').count()), 'the swap-players list starts closed');
    await until(async () => (await board('hana', M)).state.pieces.filter((p) => p.dugout === null).every((p) => p.playerId), 'every circle has a player');
    await h.waitForFunction(() => !document.querySelector('.piece.empty'), null, { timeout: 6000 });
    await a.waitForFunction(() => !document.querySelector('.piece.empty'), null, { timeout: 6000 });
    await review(h, 'laptop: lined up');
    await snap(h, 'lined-up');
  });

  await step('hover card', async () => {
    await h.locator('.piece.mine').first().hover();
    const card = h.locator('.hover-card');
    await card.waitFor();
    check((await card.locator('.stat-table th').count()) === 5, 'the hover card has no MA ST AG PA AV table');
    await inView(h, card, 'the hover card');
    await snap(h, 'hover-card');
    await h.locator('.piece:not(.mine)').last().hover();
    await card.waitFor();
    await inView(h, card, 'the hover card for a player at the far edge');
    await h.mouse.move(2, 2);
  });

  await step('keyboard: next player, arrows, numpad, a taken square', async () => {
    await h.keyboard.press('n');
    await h.waitForSelector('.piece.selected');
    const first = await selectedInfo(h);
    check(first.side === 'home', 'N selected an opponent');
    await h.keyboard.press('n');
    check((await selectedInfo(h)).num !== first.num, 'N did not go on to the next player');
    await h.keyboard.press('Shift+N');
    check((await selectedInfo(h)).num === first.num, 'Shift+N did not go back');
    const dirs = [['ArrowLeft', -1, 0], ['ArrowUp', 0, -1], ['ArrowDown', 0, 1], ['ArrowRight', 1, 0]];
    const diags = [['Numpad7', -1, -1], ['Numpad1', -1, 1], ['Numpad9', 1, -1], ['Numpad3', 1, 1]];
    for (const set of [dirs, diags]) {
      const r = await board('hana', M);
      const pc = pieceOf(r, 'home', first.num);
      const [key, dx, dy] = set.find(([, x, y]) => free(r, pc.x + x, pc.y + y));
      await h.keyboard.press(key);
      // the arrow only shows the move; nothing happens until Enter
      await h.waitForSelector('.ghost-piece');
      if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowRight') {
        await inView(h, h.locator('.confirm-bar'), 'the move confirm bar');
        await snap(h, 'confirm-move');
      }
      const still = pieceOf(await board('hana', M), 'home', first.num);
      check(still.x === pc.x && still.y === pc.y, `${key} moved the player before the move was confirmed`);
      await h.keyboard.press('Enter');
      await until(async () => { const p2 = pieceOf(await board('hana', M), 'home', first.num); return p2.x === pc.x + dx && p2.y === pc.y + dy; }, `${key} moves the player one square`);
    }
    // two quick presses move two squares (the second starts from where the first one went)
    {
      const r = await board('hana', M);
      const pc = pieceOf(r, 'home', first.num);
      const two = dirs.find(([, x, y]) => free(r, pc.x + x, pc.y + y) && free(r, pc.x + 2 * x, pc.y + 2 * y));
      if (two) {
        await h.keyboard.press(two[0]);
        await h.keyboard.press(two[0]);
        await h.keyboard.press('Enter');
        await until(async () => { const q = pieceOf(await board('hana', M), 'home', first.num); return q.x === pc.x + 2 * two[1] && q.y === pc.y + 2 * two[2]; }, 'two quick presses of an arrow key move two squares');
      }
    }
    // into a taken square: a message that says what to do, and nothing moves
    const r = await board('hana', M);
    let blocked = null;
    for (const p of r.state.pieces.filter((x) => x.side === 'home' && x.dugout === null)) {
      for (const [k, dx, dy] of dirs) if (inside(r, p.x + dx, p.y + dy) && !free(r, p.x + dx, p.y + dy)) { blocked = { p, k }; break; }
      if (blocked) break;
    }
    if (!blocked) { // put two players side by side first
      const [p1, p2] = r.state.pieces.filter((x) => x.side === 'home' && x.dugout === null);
      await pick(h, 'home', numberOf(r, p2));
      const spot = free(r, p1.x, p1.y + 1) ? { x: p1.x, y: p1.y + 1 } : { x: p1.x, y: p1.y - 1 };
      await moveTo(h, spot.x, spot.y);
      await until(async () => { const q = (await board('hana', M)).state.pieces.find((x) => x.id === p2.id); return q.x === spot.x && q.y === spot.y; }, 'a second click on the square confirms the move');
      blocked = { p: p1, k: spot.y > p1.y ? 'ArrowDown' : 'ArrowUp' };
    }
    await pick(h, 'home', numberOf(r, blocked.p));
    await h.keyboard.press(blocked.k);
    await h.waitForSelector('.alert.error:has-text("That square is taken")');
    await snap(h, 'blocked-move');
    await h.click('.board-flash button[aria-label="Dismiss"]');
  });

  await step('keyboard: statuses, moved, ball, touchdown', async () => {
    const sel = await selectedInfo(h);
    const el = pieceEl(h, sel.side, sel.num);
    for (const [k, cls] of [['p', 'prone'], ['s', 'stunned'], ['u', 'standing']]) {
      await h.keyboard.press(k);
      await until(async () => (await el.getAttribute('class')).includes(cls), `${k.toUpperCase()} makes the player ${cls}`);
    }
    await h.keyboard.press('m');
    await until(async () => (await el.getAttribute('class')).includes('moved'), 'M marks the player as moved');
    await h.keyboard.press('m');
    await until(async () => !(await el.getAttribute('class')).includes('moved'), 'M again unlocks the player');
    await h.keyboard.press('g');
    await until(async () => (await el.locator('.carry').count()) === 1, 'G gives the ball to the player');
    // a touchdown: the scorer confirms it, then the other coach does; until then it counts for nothing
    await h.keyboard.press('t');
    await h.waitForSelector('.confirm-bar.td');
    await inView(h, h.locator('.confirm-bar'), 'the touchdown confirm bar');
    await h.keyboard.press('Enter');
    await until(async () => (await board('hana', M)).state.events.some((e) => e.kind === 'td' && e.pending), 'T enters a touchdown for the other coach to confirm');
    check((await board('hana', M)).state.score[0] === 0, 'a touchdown counted before the other coach confirmed it');
    await h.waitForSelector('.spp-panel li:has-text("awaiting confirmation")');
    await a.waitForSelector('.ac-row button:has-text("Confirm")', { timeout: 6000 });
    await inView(a, a.locator('.ac-row').first(), "the opponent's confirm row");
    await snap(a, 'opponent-confirms');
    // turned down once, entered again, then confirmed: the score goes up and both teams set up for a new drive
    await a.click('.ac-row button:has-text("Didn\'t happen")');
    await until(async () => !(await board('hana', M)).state.events.length, '"Didn\'t happen" removes the touchdown');
    await h.keyboard.press('t');
    await h.keyboard.press('Enter');
    await a.click('.ac-row button:has-text("Confirm")', { timeout: 6000 });
    await until(async () => (await board('hana', M)).state.score[0] === 1, 'the other coach confirming scores the touchdown');
    await h.waitForSelector('.drive-setup', { timeout: 6000 });
    const r = await board('hana', M);
    check(r.state.setup?.kicking === 'home' && !r.state.ball && r.state.active === 'away', 'a touchdown did not reset the board for a new drive');
    check(r.state.pieces.filter((p) => p.dugout === null).every((p) => p.status === 'standing'), 'players are still down after the touchdown');
    await a.waitForFunction(() => document.querySelector('.bh-score span')?.textContent?.startsWith('1'), null, { timeout: 6000 });
    await snap(h, 'touchdown');
    // the new-drive banner fits, then the score comes back off (the away coach can undo their confirm)
    await inView(h, h.locator('.drive-setup'), 'the new-drive banner');
    await a.keyboard.press('Control+z');
    await until(async () => (await board('hana', M)).state.score[0] === 0, 'Ctrl+Z takes back the confirmed touchdown');
    await h.click('.ac-row button:has-text("Withdraw")');
    await until(async () => !(await board('hana', M)).state.events.length, 'the touchdown can be withdrawn');
    await h.click('summary:has-text("Turn & half controls")').catch(() => {});
    if ((await board('hana', M)).state.active !== 'home') await h.click('button:has-text("Home team\'s turn")');
    await until(async () => (await board('hana', M)).state.active === 'home', 'the turn is back with the home team');
  });

  await step('dice: keys and every button', async () => {
    for (const [key, kind, n] of [['1', 'block', 1], ['2', 'block', 2], ['3', 'block', 3], ['d', 'd6', 1], ['Shift+D', '2d6', 0]]) {
      const before = await logLength('hana', M);
      await h.keyboard.press(key);
      await until(async () => (await logLength('hana', M)) === before + 1, `${key} rolls`);
      const d = await lastDice('hana', M);
      check(d.kind === kind && (!n || d.results.length === n), `${key} rolled ${d.kind} ×${d.results.length}, not ${kind}`);
    }
    await h.waitForSelector('.last-roll .die');
    const buttons = h.locator('.dice-buttons:not(.game-buttons) button');
    const count = await buttons.count();
    check(count >= 10, `only ${count} dice buttons`);
    const before = await logLength('hana', M);
    for (let i = 0; i < count; i++) { await buttons.nth(i).click(); await sleep(120); }
    await until(async () => (await logLength('hana', M)) === before + count, 'every dice button rolls');
    await a.waitForSelector('.last-roll .die');
    await review(h, 'laptop: after rolling');
    await snap(h, 'dice');
    // re-rolls: R uses one of yours, the buttons add it back
    const rr = (await board('hana', M)).state.rerolls.home;
    await h.keyboard.press('r');
    await until(async () => (await board('hana', M)).state.rerolls.home === rr - 1, 'R uses a team re-roll');
    await h.click('button[aria-label="Add a home re-roll"]');
    await until(async () => (await board('hana', M)).state.rerolls.home === rr, 'the + button adds a re-roll');
  });

  await step('rules-aware rolls: weather, kick-off, tests, armour, Apothecary, block', async () => {
    const lastText = async () => [...(await board('hana', M)).state.log].pop().text;
    // weather and kick-off from the dice tray; both coaches see them
    await h.locator('.game-buttons button', { hasText: 'Weather' }).click();
    await until(async () => (await board('hana', M)).state.weather, 'the Weather button rolls the weather');
    await a.waitForSelector('.bh-weather');
    await h.locator('.game-buttons button', { hasText: 'Kick-off' }).click();
    await until(async () => (await board('hana', M)).state.kickoff, 'the Kick-off button rolls the kick-off event');
    await a.waitForSelector('.game-rolls-now >> text=Kick-off:');
    check(/of 6/.test(await h.locator('.bh-turn').innerText()), 'the header does not say "Turn X of 6"');
    // a Rush from the player panel, and O for a Dodge, each with its target number
    let r = await board('hana', M);
    const mine = r.state.pieces.find((p) => p.side === 'home' && p.dugout === null && p.status === 'standing' && p.playerId);
    const num = numberOf(r, mine);
    await pick(h, 'home', num);
    const rolls = h.locator('.piece-panel .rolls');
    await rolls.waitFor();
    check(/Rush\s*2\+|Rush\s*3\+/.test(await rolls.innerText()), 'the Rush button does not show its target number');
    await rolls.locator('button', { hasText: 'Rush' }).click();
    await until(async () => /^Rush for .*needs \d\+/.test(await lastText()), 'the Rush button rolls a rush with its target');
    await h.keyboard.press('o');
    await until(async () => /^Dodge for .*needs \d\+/.test(await lastText()), 'O rolls a Dodge with its target');
    await review(h, 'laptop: player rolls');
    await snap(h, 'player-rolls');
    // an Apothecary for this game (the + in the header), then armour rolls until the player is hurt
    await h.click('button[aria-label="Add a home Apothecary"]');
    await until(async () => (await board('hana', M)).state.apothecaries.home === 1, 'the + button adds an Apothecary');
    await h.keyboard.press('a');
    await until(async () => /Armour roll against/.test(await lastText()), 'A makes an Armour roll');
    for (let i = 0; i < 60; i++) {
      r = await board('hana', M);
      if (r.state.pieces.find((p) => p.id === mine.id).dugout) break;
      await API.hana.call('POST', `/boards/${M}/action`, { action: { type: 'armour', pieceId: mine.id }, as: 'home' });
    }
    r = await board('hana', M);
    const hurt = r.state.pieces.find((p) => p.id === mine.id);
    check(hurt.dugout === 'ko' || hurt.dugout === 'cas', 'sixty Armour rolls never hurt the player');
    if (hurt.dugout) {
      await h.waitForSelector(`.dugout .dbox.${hurt.dugout} .mini-piece`);
      if (!(await h.locator('.piece-panel').count())) await h.locator(`.dugout .dbox.${hurt.dugout} .mini-piece`).first().click();
      await h.locator('.piece-panel .rolls button', { hasText: 'Use the Apothecary' }).click();
      await until(async () => (await board('hana', M)).state.apothecaries.home === 0, 'the Apothecary is used');
      const after = (await board('hana', M)).state.pieces.find((p) => p.id === mine.id);
      if (after.apothecary) {
        await h.locator('.apo-pick button').first().click();
        await until(async () => !(await board('hana', M)).state.pieces.find((p) => p.id === mine.id).apothecary, 'the coach keeps one Casualty result');
      }
      // put the player back on the pitch for the rest of the run
      const now = await board('hana', M);
      const p2 = now.state.pieces.find((p) => p.id === mine.id);
      if (p2.dugout) { const spot = freeSquare(now, 3); await API.hana.call('POST', `/boards/${M}/action`, { action: { type: 'move', pieceId: mine.id, x: spot.x, y: spot.y }, as: 'home' }); }
      await API.hana.call('POST', `/boards/${M}/action`, { action: { type: 'status', pieceId: mine.id, status: 'standing' }, as: 'home' });
    }
    await h.keyboard.press('Escape');
    // a block from the player menu: the coach whose turn it is puts a player next to an opponent
    r = await board('hana', M);
    const turn = r.state.active;
    const coach = turn === 'home' ? h : a;
    const who = turn === 'home' ? 'hana' : 'ari';
    const foe = r.state.pieces.find((p) => p.side !== turn && p.dugout === null && p.status === 'standing' && p.playerId && free(r, p.x + (turn === 'home' ? -1 : 1), p.y));
    const att = r.state.pieces.find((p) => p.side === turn && p.dugout === null && p.playerId && !p.moved);
    await API[who].call('POST', `/boards/${M}/action`, { action: { type: 'move', pieceId: att.id, x: foe.x + (turn === 'home' ? -1 : 1), y: foe.y }, as: turn });
    await API[who].call('POST', `/boards/${M}/action`, { action: { type: 'status', pieceId: att.id, status: 'standing' }, as: turn });
    await sleep(1800);
    await pieceEl(coach, foe.side, numberOf(r, foe)).click({ button: 'right' });
    const menu = coach.locator('.piece-menu');
    await menu.waitFor();
    await menu.locator('button', { hasText: 'Block with' }).first().click();
    await until(async () => / blocks .*ST \d+.*against \d+/.test(await lastText()), 'the menu rolls a block with the right number of dice');
    // block options in the player panel: a Blitz with +1 Strength
    await coach.keyboard.press('Escape');
    await pick(coach, turn, numberOf(r, att));
    const panel = coach.locator('.piece-panel .rolls');
    await panel.locator('label.check', { hasText: 'Blitz' }).locator('input').check();
    await panel.locator('label.rolls-mod', { hasText: 'Blocker ST' }).locator('select').selectOption('1');
    check(/Blitz /.test(await panel.innerText()), 'ticking Blitz does not change the block button');
    await review(coach, 'laptop: block options');
    await snap(coach, 'block-options');
    await panel.locator('button', { hasText: 'Blitz ' }).first().click();
    await until(async () => / blitzes .*\+1 ST to the blocker.*ST \d+/.test(await lastText()), 'the Blitz button rolls a blitz with the Strength modifier');
    // a foul on the opponent once they are down
    await API[who].call('POST', `/boards/${M}/action`, { action: { type: 'status', pieceId: foe.id, status: 'prone' }, as: turn });
    await coach.waitForSelector('.piece-panel .rolls button:has-text("Foul ")');
    await panel.locator('button', { hasText: 'Foul ' }).first().click();
    await until(async () => / fouls .*against \d+\+/.test(await lastText()), 'the Foul button makes a foul with its Armour roll');
    // a block result applied from its buttons: pick a result, a marked square for the push, then follow up or stay
    // (the two players are put side by side again in No Man's Land, whatever the foul did)
    const doAct = (action) => API[who].call('POST', `/boards/${M}/action`, { action, as: turn });
    let pushRes = null;
    for (let tries = 0; tries < 8 && !pushRes; tries++) {
      const rr = await board(who, M);
      let spot = null;
      for (let x = 8; x < 11 && !spot; x++) for (let y = 3; y < 8 && !spot; y++) if (free(rr, x, y) && free(rr, x + 1, y)) spot = { x, y };
      const [ax, fx] = turn === 'home' ? [spot.x, spot.x + 1] : [spot.x + 1, spot.x];
      await doAct({ type: 'moved', pieceId: att.id, moved: false });
      await doAct({ type: 'move', pieceId: att.id, x: ax, y: spot.y });
      await doAct({ type: 'status', pieceId: att.id, status: 'standing' });
      await doAct({ type: 'move', pieceId: foe.id, x: fx, y: spot.y });
      await doAct({ type: 'status', pieceId: foe.id, status: 'standing' });
      const b = await doAct({ type: 'block', pieceId: att.id, targetId: foe.id });
      const results = b?.state?.lastRoll?.results ?? [];
      if (results.some((x) => ['Push', 'Stumble', 'Pow'].includes(x))) pushRes = b.state.lastRoll;
    }
    check(!!pushRes, 'a block with a push result could be rolled');
    if (pushRes) {
      const chooserPage = pushRes.chooser === 'home' ? h : a;
      await chooserPage.waitForSelector('.block-result button');
      // the page polls, so wait until it shows this roll's faces rather than an earlier block's
      const want = [...new Set(pushRes.results.map((f) => (f === 'Pow' ? 'POW' : f)))].sort().join('|');
      await until(async () => {
        const shown = await chooserPage.locator('.block-result button').allInnerTexts();
        return [...new Set(shown.filter((t) => !t.includes(':') && !t.includes('(')))].sort().join('|') === want;
      }, 'the block result buttons show the faces rolled');
      await review(chooserPage, 'laptop: block result buttons');
      await snap(chooserPage, 'block-result');
      await chooserPage.locator('.block-result button', { hasText: /^(Push|POW|Stumble)$/ }).first().click();
      const attPage = turn === 'home' ? h : a;
      await until(async () => /chose (Push|POW|Stumble)/.test((await board('hana', M)).state.log.map((l) => l.text).join('\n')), 'the result button applies the block result');
      let st = (await board('hana', M)).state;
      if (st.push?.stage === 'square') {
        const pickPage = st.push.chooser === 'home' ? h : a;
        await pickPage.waitForSelector('.push-opt');
        await review(pickPage, 'laptop: push squares marked');
        await snap(pickPage, 'push-squares');
        const box = await pickPage.locator('.push-opt').first().boundingBox();
        await pickPage.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await until(async () => (await board('hana', M)).state.push?.stage !== 'square', 'clicking a marked square pushes the player there');
        st = (await board('hana', M)).state;
      }
      if (st.push?.stage === 'follow') {
        await attPage.waitForSelector('.push-offer button:has-text("Follow up")');
        await attPage.locator('.push-offer button', { hasText: 'Follow up' }).click();
        await until(async () => !(await board('hana', M)).state.push, 'the follow-up button finishes the push');
      }
      check(/is pushed|stays put|follows up|Stand Firm/.test((await board('hana', M)).state.log.slice(-4).map((l) => l.text).join(' ')), 'the push is recorded in the log');
    }
    // what the pitch counts, and a rules problem reported from the pitch
    await coach.click('button:has-text("What the pitch counts")');
    await coach.waitForSelector('.modal .rules-counted');
    await review(coach, 'laptop: what the pitch counts');
    await snap(coach, 'rules-counted');
    await coach.click('.modal button:has-text("Report a rules problem")');
    await coach.waitForSelector('.modal textarea');
    await coach.locator('.modal textarea').fill('The foul should have had one more assist.');
    await review(coach, 'laptop: report a rules problem');
    await coach.click('.modal button:has-text("Send report")');
    await coach.waitForSelector('.modal >> text=Thanks');
    await coach.click('.modal button[aria-label="Close"]');
    const reports = await API.sol.call('GET', '/rules-reports');
    check(reports?.[0]?.message === 'The foul should have had one more assist.' && reports[0].line, 'the report (with the roll flagged) does not reach the commissioner');
  });

  await step('ruleset, Distracted and the re-roll offer', async () => {
    check(/Sevens/.test(await h.locator('.bh-rules').innerText()), 'the header does not name the ruleset');
    let r = await board('hana', M);
    const turn = r.state.active;
    const coach = turn === 'home' ? h : a;
    const who = turn === 'home' ? 'hana' : 'ari';
    const mine = r.state.pieces.find((p) => p.side === turn && p.dugout === null && p.status === 'standing' && p.playerId && !p.moved);
    await coach.keyboard.press('Escape');
    await pick(coach, turn, numberOf(r, mine));
    const rolls = coach.locator('.piece-panel .rolls');
    await rolls.locator('label.check', { hasText: 'Distracted' }).locator('input').click();
    await until(async () => (await board(who, M)).state.pieces.find((p) => p.id === mine.id).distracted, 'the Distracted tick marks the player');
    await coach.waitForSelector('.piece .cond');
    await rolls.locator('label.check', { hasText: 'Distracted' }).locator('input').click();
    await until(async () => !(await board(who, M)).state.pieces.find((p) => p.id === mine.id).distracted, 'unticking Distracted clears it');
    // fail a Rush, then the re-roll offer in the dice tray uses a team re-roll
    await API[who].call('POST', `/boards/${M}/action`, { action: { type: 'reroll', side: turn, delta: 1 }, as: turn });
    for (let i = 0; i < 40; i++) {
      await API[who].call('POST', `/boards/${M}/action`, { action: { type: 'test', pieceId: mine.id, kind: 'rush', extra: -3 }, as: turn });
      r = await board(who, M);
      if (r.state.lastRoll && !r.state.lastRoll.ok) break;
    }
    check(r.state.lastRoll && !r.state.lastRoll.ok, 'forty Rushes at 5+ never failed');
    const offer = coach.locator('.reroll-offer');
    await offer.waitFor();
    await review(coach, 'laptop: re-roll offer');
    await snap(coach, 'reroll-offer');
    const before = r.state.rerolls[turn];
    await offer.locator('button', { hasText: 'Team re-roll' }).click();
    await until(async () => (await board(who, M)).state.lastRoll?.rerolled, 'the Team re-roll button re-rolls the Rush');
    check((await board(who, M)).state.rerolls[turn] === before - 1, 'the team re-roll was not used up');
    await coach.waitForSelector('.reroll-offer', { state: 'detached' });
    // the practice page offers every ruleset
    await coach.goto(`${B}/practice`);
    await coach.waitForSelector('#pr-rules');
    check((await coach.locator('#pr-rules option').count()) >= 3, 'the practice page does not list the rulesets');
    await review(coach, 'laptop: practice page');
    await coach.goto(url(M));
    await coach.waitForSelector('.pitch .piece');
  });

  await step('right-click menu, dugout boxes, putting players back', async () => {
    const r = await board('hana', M);
    const target = r.state.pieces.filter((p) => p.side === 'home' && p.dugout === null)[1];
    const num = numberOf(r, target);
    const el = pieceEl(h, 'home', num);
    await el.click({ button: 'right' });
    const menu = h.locator('.piece-menu');
    await menu.waitFor();
    await inView(h, menu, 'the player menu');
    for (const item of ['Touchdown', 'Mark as moved', 'Knock down', "To KO'd", 'To Casualties', 'Measure a pass']) {
      check(await menu.locator('button', { hasText: item }).count(), `the player menu has no "${item}"`);
    }
    await review(h, 'laptop: player menu');
    await snap(h, 'menu');
    await h.keyboard.press('Escape');
    check(!(await menu.count()), 'Escape does not close the player menu');
    await el.click({ button: 'right' });
    await menu.locator('button', { hasText: 'Knock down' }).click();
    await until(async () => (await el.getAttribute('class')).includes('prone'), 'the menu knocks the player down');
    // a player near the right edge: the menu stays on the screen
    await h.locator('.piece').last().click({ button: 'right' });
    await inView(h, menu, 'the player menu at the edge of the pitch');
    await h.keyboard.press('Escape');
    // to the KO'd box and back
    await el.click({ button: 'right' });
    await menu.locator('button', { hasText: "To KO'd" }).click();
    await h.locator('.dugout').first().locator('.dbox.ko .mini-piece').waitFor();
    await h.locator('.dugout').first().locator('.dbox.ko .mini-piece').click();
    let spot = freeSquare(await board('hana', M), 3);
    await moveTo(h, spot.x, spot.y);
    await until(async () => pieceOf(await board('hana', M), 'home', num).dugout === null, 'a KO\'d player goes back on the pitch');
    // C sends to the Casualties box
    await pick(h, 'home', num);
    await h.keyboard.press('c');
    const cas = h.locator('.dugout').first().locator('.dbox.cas .mini-piece');
    await cas.waitFor();
    // the player stays selected in the box, ready to go back on (a click would deselect them)
    check((await cas.getAttribute('class')).includes('selected'), 'the player is no longer selected after C');
    spot = freeSquare(await board('hana', M), 3);
    await moveTo(h, spot.x, spot.y);
    await until(async () => pieceOf(await board('hana', M), 'home', num).dugout === null, 'a casualty goes back on the pitch');
    await h.keyboard.press('Escape');
  });

  await step('the ball: pick up, drop, bounce, scatter, deviate, throw-in, off the pitch', async () => {
    const place = async (x, y) => {
      const r = await board('hana', M);
      if (r.state.carrier) await h.locator('.piece .carry').first().click();
      else if (r.state.ball) await h.locator('.ball-token').click();
      else { await h.keyboard.press('Escape'); await pick(h, 'home', numberOf(r, r.state.pieces.find((p) => p.side === 'home' && p.dugout === null))); await h.keyboard.press('g'); await sleep(400); await h.locator('.piece .carry').first().click(); }
      await h.waitForSelector('.ball-panel');
      await hit(h, x, y);
      await until(async () => { const s = (await board('hana', M)).state; return s.ball && s.ball.x === x && s.ball.y === y && !s.carrier; }, `the ball lands on ${x + 1}, ${y + 1}`);
    };
    const spot = freeSquare(await board('hana', M), 4);
    await place(spot.x, spot.y);
    await h.waitForSelector('.ball-token');
    for (const [how, label] of [['key', 'B'], ['button', 'Scatter ×3'], ['button', 'Deviate']]) {
      if (!(await board('hana', M)).state.ball) await place(spot.x, spot.y);
      const before = await logLength('hana', M);
      if (how === 'key') await h.keyboard.press('b'); else await h.click(`.pitch-tools button:has-text("${label}")`);
      await until(async () => (await logLength('hana', M)) > before, `${label} moves the loose ball`);
    }
    // a ball on the sideline offers a throw-in
    const r = await board('hana', M);
    const edge = [...Array(r.state.length).keys()].map((x) => ({ x, y: 0 })).find((s) => free(r, s.x, s.y) && s.x > 2);
    await place(edge.x, edge.y);
    const before = await logLength('hana', M);
    await h.click('.pitch-tools button:has-text("Throw-in")');
    await until(async () => (await logLength('hana', M)) > before, 'the throw-in moves the ball');
    await snap(h, 'loose-ball');
    if (!(await board('hana', M)).state.ball) await place(spot.x, spot.y);
    await h.locator('.ball-token').click();
    await h.click('.ball-panel button:has-text("Take it off the pitch")');
    await until(async () => !(await board('hana', M)).state.ball, 'the ball comes off the pitch');
  });

  await step('range ruler and tackle zones', async () => {
    const r = await board('hana', M);
    const thrower = r.state.pieces.find((p) => p.side === 'home' && p.dugout === null);
    await pick(h, 'home', numberOf(r, thrower));
    await h.keyboard.press('l');
    await h.waitForSelector('.tool-hint:has-text("Now click the target")');
    const to = { x: Math.min(r.state.length - 2, thrower.x + 5), y: thrower.y };
    await square(h, to.x, to.y).hover({ force: true });
    await h.waitForSelector('.ruler-label');
    await hit(h, to.x, to.y);
    await until(async () => (await board('hana', M)).state.ruler, 'the ruler is shared');
    await a.waitForSelector('.ruler-label', { timeout: 6000 });
    check(/Quick|Short|Long/.test(await a.locator('.ruler-label').innerText()), 'the ruler label does not name the pass range');
    await snap(h, 'ruler');
    await h.click('button:has-text("Clear ruler")');
    await until(async () => !(await board('hana', M)).state.ruler, 'Clear ruler clears it');
    // the button way, from an empty square
    await h.click('button:has-text("Range ruler")');
    await h.waitForSelector('.tool-hint:has-text("Click the thrower")');
    await h.click('button:has-text("Range ruler")');
    // Z shows tackle zones
    await h.keyboard.press('z');
    await h.waitForSelector('.tz');
    await review(h, 'laptop: tackle zones');
    await snap(h, 'zones');
    await h.keyboard.press('z');
    check(!(await h.locator('.tz').count()), 'Z again hides the tackle zones');
  });

  await step('turn clock', async () => {
    await h.click('.turn-clock button:has-text("Clock")');
    await h.waitForSelector('.tc-settings');
    await h.locator('.tc-settings select').selectOption('120');
    await until(async () => (await board('hana', M)).state.timer.seconds === 120, 'the clock is set to 2 minutes');
    await h.locator('.tc-settings input[type=checkbox]').click();
    await until(async () => (await board('hana', M)).state.timer.force, '"Running out ends the turn" is saved');
    await h.waitForFunction(() => document.querySelector('.tc-settings input[type=checkbox]')?.checked);
    await h.locator('.tc-settings input[type=checkbox]').click();
    await until(async () => !(await board('hana', M)).state.timer.force, '"Running out ends the turn" can be turned off');
    await h.click('.turn-clock button:has-text("Start")');
    await until(async () => (await board('hana', M)).state.timer.startedAt, 'the clock starts');
    await inView(h, h.locator('.tc-settings'), 'the clock settings');
    await snap(h, 'clock');
    await h.click('.turn-clock button:has-text("Clock")');
  });

  await step('chat, and typing never fires a shortcut', async () => {
    const before = (await board('hana', M)).state;
    await h.fill('input[aria-label="Message"]', 'e is for end turn, but not while typing');
    await h.locator('input[aria-label="Message"]').press('e');
    await h.click('.board-log button:has-text("Send")');
    await a.waitForSelector('.log-list li:has-text("not while typing")', { timeout: 6000 });
    const after = (await board('hana', M)).state;
    check(after.active === before.active && after.turns.home === before.turns.home, 'typing "e" in the chat ended the turn');
  });

  await step('keyboard focus is visible', async () => {
    await h.locator('button:has-text("Tackle zones")').focus();
    await h.keyboard.press('Tab');
    const f = await h.evaluate(() => { const e = document.activeElement; const cs = getComputedStyle(e); return { tag: e.tagName, text: e.textContent?.trim().slice(0, 20), outline: cs.outlineStyle, width: parseFloat(cs.outlineWidth), shadow: cs.boxShadow }; });
    check((f.outline !== 'none' && f.width >= 1) || f.shadow !== 'none', `no visible focus on ${f.tag} "${f.text}"`);
  });

  await step('shortcut help', async () => {
    await h.keyboard.press('?');
    const modal = h.locator('.modal:has-text("Keyboard shortcuts")');
    await modal.waitFor();
    check((await modal.locator('table.shortcuts tr').count()) >= 15, 'the shortcut list is short');
    await review(h, 'laptop: shortcut help');
    await snap(h, 'shortcuts');
    await h.keyboard.press('Escape');
    check(!(await modal.count()), 'Escape does not close the shortcut list');
    await h.click('button:has-text("Shortcuts")');
    await modal.waitFor();
    await h.keyboard.press('Escape');
  });

  await step('end turn, the opponent pushes, moves and undoes', async () => {
    await API.hana.call('POST', `/boards/${M}/action`, { action: { type: 'set_active', side: 'home' }, as: 'home' });
    await h.waitForSelector('.board-header button:has-text("End turn")', { timeout: 6000 });
    await h.keyboard.press('e');
    await a.waitForSelector('.board-header button:has-text("End turn")', { timeout: 6000 });
    await h.waitForSelector('.bh-wait:has-text("Waiting for")', { timeout: 6000 });
    // Ari pushes one of Hana's players
    let r = await board('ari', M);
    const victim = r.state.pieces.find((p) => p.side === 'home' && p.dugout === null);
    await pick(a, 'home', numberOf(r, victim));
    const spot = freeSquare(r, 3);
    await moveTo(a, spot.x, spot.y);
    await until(async () => { const p = (await board('ari', M)).state.pieces.find((x) => x.id === victim.id); return p.x === spot.x && p.y === spot.y; }, 'the away coach pushes a home player on their turn');
    // moves one of theirs with the keyboard, then undoes it
    await a.keyboard.press('Escape');
    await a.keyboard.press('n');
    const sel = await selectedInfo(a);
    r = await board('ari', M);
    const pc = pieceOf(r, 'away', sel.num);
    const [key, dx, dy] = [['ArrowRight', 1, 0], ['ArrowUp', 0, -1], ['ArrowDown', 0, 1], ['ArrowLeft', -1, 0]].find(([, x, y]) => free(r, pc.x + x, pc.y + y));
    await a.keyboard.press(key);
    await a.keyboard.press('Enter');
    await until(async () => pieceOf(await board('ari', M), 'away', sel.num).x === pc.x + dx, 'the away coach moves by keyboard');
    // the quick-undo bar shows the move, then its button (or Ctrl+Z) takes it back
    await a.waitForSelector('.confirm-bar:has-text("Undo")');
    await inView(a, a.locator('.confirm-bar'), 'the quick-undo bar');
    await a.keyboard.press('Control+z');
    await until(async () => { const p = pieceOf(await board('ari', M), 'away', sel.num); return p.x === pc.x && p.y === pc.y; }, 'Ctrl+Z undoes the move');
    await review(a, 'desktop: away coach\'s turn');
    await snap(a, 'away-turn');
    await a.keyboard.press('e');
    await h.waitForSelector('.board-header button:has-text("End turn")', { timeout: 6000 });
  });

  await step('line-up tools: reserve circle, reset formation, turn and half', async () => {
    await h.keyboard.press('Escape');
    const count = (await board('hana', M)).state.pieces.length;
    await h.click('button:has-text("+ Reserve circle")');
    await until(async () => (await board('hana', M)).state.pieces.length === count + 1, 'a reserve circle is added');
    await h.locator('.dugout').first().locator('.dbox.reserves .mini-piece').last().click();
    await h.click('.piece-panel button:has-text("Remove circle")');
    await until(async () => (await board('hana', M)).state.pieces.length === count, 'the reserve circle is removed');
    await h.click('button:has-text("Reset formation")');
    await h.click('summary:has-text("Turn & half controls")');
    await h.click('button:has-text("Away team\'s turn")');
    await until(async () => (await board('hana', M)).state.active === 'away', 'the turn can be handed to the away team');
    await h.click('button:has-text("Home team\'s turn")');
    await until(async () => (await board('hana', M)).state.active === 'home', 'and back');
    await h.click('button:has-text("Next half")');
    await until(async () => (await board('hana', M)).state.half === 2, 'the next half starts');
    await review(h, 'laptop: line-up tools');
  });

  await step('a coach who is only watching', async () => {
    const v = await mk({ viewport: { width: 1366, height: 768 } }, 'Vic');
    await login(v, 'Vic', '4444');
    await v.goto(url(M));
    await v.waitForSelector('.alert:has-text("You are watching")');
    check(!(await v.locator('button:has-text("End turn")').count()), 'a spectator has an End turn button');
    check(!(await v.locator('.dice-buttons').count()), 'a spectator can roll dice');
    const before = await logLength('hana', M);
    for (const k of ['e', '1', 'd', 'r']) await v.keyboard.press(k);
    await sleep(500);
    check((await logLength('hana', M)) === before, 'a spectator\'s keys change the game');
    await v.locator('.piece').first().click({ button: 'right' });
    await v.waitForSelector('.piece-menu:has-text("You are watching")');
    await v.keyboard.press('Escape');
    await v.mouse.move(5, 5);
    await v.locator('.piece').first().hover();
    await v.waitForSelector('.hover-card');
    await review(v, 'laptop: spectator');
    await snap(v, 'spectator');
    await v.context().close();
  });

  await step('practice pitch: one coach plays both sides', async () => {
    await h.goto(`${B}/practice/${ids.practice}`);
    await h.waitForSelector('.acting-as');
    const pr = () => API.hana.call('GET', `/practice/${ids.practice}`);
    const first = (await pr()).state.active;
    const other = first === 'home' ? 'Iron Tusk Raiders' : 'Altdorf Archers';
    await h.click(`.acting-as button:has-text("${other}")`);
    await h.waitForSelector('.bh-wait:has-text("Waiting for")');
    check(await h.locator(`.acting-as button:has-text("${other}")`).getAttribute('aria-pressed') === 'true', 'the acting-as button does not show it is pressed');
    await h.click('.acting-as button:has-text("Follow the turn")');
    await h.waitForSelector('.board-header button:has-text("End turn")');
    await h.keyboard.press('e');
    await until(async () => (await pr()).state.active !== first, 'E ends the turn on the practice pitch');
    await h.waitForSelector('.board-header button:has-text("End turn")'); // following the turn: now playing the away side
    await review(h, 'laptop: practice');
    await snap(h, 'practice');
  });

  await step('eleven-a-side pitch on laptop and desktop', async () => {
    for (const [p, n] of [[h, 'laptop'], [a, 'desktop']]) {
      await p.goto(url(ids.bigMatch));
      await p.waitForSelector('.pitch .piece');
      const box = await p.locator('.pitch').boundingBox();
      check(box.height <= p.viewportSize().height - 20, `${n}: the eleven-a-side pitch (${Math.round(box.height)} px) is taller than the screen`);
      await review(p, `${n}: eleven-a-side`);
      await snap(p, `${n}-elevens`);
    }
  });

  // ---- the phone: Ari on a Pixel 7
  await step('phone: tap, hold, quick bar, dock and sheets', async () => {
    const p = await mk({ ...devices['Pixel 7'] }, 'phone');
    await login(p, 'Ari', '2222');
    await p.goto(url(M));
    await p.waitForSelector('.pitch .piece');
    await review(p, 'phone: pitch', { touch: true });
    // tap a player: the quick bar shows them, and they stay in view above it
    await p.locator('.piece.mine').last().tap();
    const qb = p.locator('.quick-bar');
    await qb.waitFor();
    const qbBox = await qb.boundingBox();
    check(qbBox.height < 0.35 * p.viewportSize().height, `the quick bar takes ${Math.round(qbBox.height)} px of the screen`);
    const selBox = await p.locator('.piece.selected').boundingBox();
    check(selBox.y + selBox.height <= qbBox.y + 2, 'the selected player is hidden under the quick bar');
    await review(p, 'phone: quick bar', { touch: true });
    await snap(p, 'phone-quick-bar');
    const sel = await selectedInfo(p);
    await qb.locator('button:has-text("Prone")').tap();
    await until(async () => pieceOf(await board('ari', M), 'away', sel.num).status === 'prone', 'Prone in the quick bar');
    await qb.locator('button:has-text("Stand up")').tap();
    // tap an empty square to move
    let r = await board('ari', M);
    const pc = pieceOf(r, 'away', sel.num);
    const dest = [[1, 0], [0, 1], [0, -1], [-1, 0]].map(([dx, dy]) => ({ x: pc.x + dx, y: pc.y + dy })).find((s) => free(r, s.x, s.y));
    await hit(p, dest.x, dest.y, 'tap');
    // on a phone the confirm bar sits at the top, clear of the quick bar and the dock (a second tap on the square confirms too)
    const bar = p.locator('.confirm-bar');
    await bar.waitFor();
    await inView(p, bar, 'the move confirm bar on a phone');
    const dock = await p.locator('.board-dock').boundingBox();
    const bb = await bar.boundingBox();
    if (dock) check(bb.y + bb.height <= dock.y + 1, 'the confirm bar is hidden under the phone dock');
    await review(p, 'phone: confirm a move', { touch: true });
    await snap(p, 'phone-confirm-move');
    await bar.locator('button:has-text("Confirm move")').tap();
    await until(async () => { const q = pieceOf(await board('ari', M), 'away', sel.num); return q.x === dest.x && q.y === dest.y; }, 'tap a square to move the selected player');
    await qb.locator('button[aria-label="Deselect"]').tap();
    // hold a player for the menu
    const target = p.locator('.piece.mine').first();
    const tb = await target.boundingBox();
    const cdp = await p.context().newCDPSession(p);
    const at = { x: tb.x + tb.width / 2, y: tb.y + tb.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await sleep(700);
    const events = (await board('ari', M)).state.events.length;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const menu = p.locator('.piece-menu');
    await menu.waitFor({ timeout: 3000 });
    // lifting the finger must neither close the menu nor choose what is under it
    await sleep(800);
    check(await menu.count(), 'lifting the finger closes the player menu');
    check((await board('ari', M)).state.events.length === events, 'lifting the finger chose an item in the player menu');
    const mb = await menu.boundingBox();
    check(!(at.x >= mb.x && at.x <= mb.x + mb.width && at.y >= mb.y && at.y <= mb.y + mb.height), 'the player menu opens under the finger');
    await inView(p, menu, 'the phone player menu');
    await review(p, 'phone: player menu', { touch: true });
    await snap(p, 'phone-menu');
    await menu.locator('button', { hasText: 'Mark as moved' }).tap();
    await until(async () => (await board('ari', M)).state.pieces.some((q) => q.side === 'away' && q.moved), 'the held menu marks a player as moved');
    check(!(await p.locator('.piece-menu').count()), 'the menu stays open after choosing');
    // the dock
    for (const [tab, panel] of [['Dice', '.dice-tray'], ['Team', '.panel'], ['SPP', '.spp-panel'], ['Log', '.board-log']]) {
      await p.locator(`.board-dock button:has-text("${tab}")`).tap();
      const sheet = p.locator('.board-sheet');
      await sheet.waitFor();
      await sheet.locator(panel).first().waitFor();
      await inView(p, sheet, `the ${tab} sheet`);
      await review(p, `phone: ${tab} sheet`, { touch: true });
      await snap(p, `phone-${tab.toLowerCase()}`);
      if (tab === 'Dice') {
        const before = await logLength('ari', M);
        await sheet.locator('button:has-text("2 Block")').tap();
        await until(async () => (await logLength('ari', M)) === before + 1, 'rolling from the dice sheet');
        await p.waitForSelector('.board-dock .dock-roll');
      }
      if (tab === 'Log') {
        await sheet.locator('input[aria-label="Message"]').fill('Sent from a phone');
        await sheet.locator('button:has-text("Send")').tap();
        await h.goto(url(M));
        await h.waitForSelector('.log-list li:has-text("Sent from a phone")', { timeout: 6000 });
      }
      await sheet.locator('button[aria-label="Close"]').tap();
    }
    await p.context().close();
  });

  await step('small phone: a turn from the dock', async () => {
    const p = await mk({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'small phone');
    await login(p, 'Hana', '1111');
    await p.goto(url(M));
    await p.waitForSelector('.board-dock');
    await review(p, 'small phone: pitch', { touch: true });
    if ((await board('hana', M)).state.active === 'home') {
      await p.locator('.board-dock button:has-text("End turn")').tap();
      await until(async () => (await board('hana', M)).state.active === 'away', 'End turn from the dock');
    }
    await snap(p, 'small-phone');
    await p.context().close();
  });

  console.log(JSON.stringify({ errors, ux }, null, 1));
  await browser.close();
  if (errors.length || ux.length) process.exitCode = 1;
})().catch(async (e) => {
  console.log('FAILED', e.stack, JSON.stringify({ errors, ux }, null, 1));
  await browser?.close();
  process.exit(1);
});
