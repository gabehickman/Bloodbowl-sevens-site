// Usage: start a fresh server (e.g. DB_PATH=/tmp/e2e.db PORT=3123 npm start after npm run build),
// then: BASE=http://localhost:3123 node scripts/e2e.cjs   (needs the playwright package and Chromium)
// Full click-through of every screen, with overflow detection at desktop and phone widths.
const { chromium, devices } = require('playwright');
const S = process.env.SHOTS ?? require('path').resolve('e2e-shots') + '/';
const B = process.env.BASE ?? 'http://localhost:3123';
require('fs').mkdirSync(S, { recursive: true });

const errors = [];
const refusals = []; // HTTP errors the script provoked on purpose (wrong PIN etc.)
let allowHttp = 0;
const overflowReport = [];
const visited = new Set();
const gone = new Set(); // pages the script deleted on purpose
let shot = 0;

async function overflow(page, label) {
  const found = await page.evaluate(() => {
    const out = [];
    const docW = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > docW + 1) out.push(`PAGE scrolls sideways ${document.documentElement.scrollWidth}>${docW}`);
    const inScroller = (el) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true;
      }
      return false;
    };
    const desc = (el) => {
      const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '';
      return `${el.tagName.toLowerCase()}${cls} "${(el.textContent || '').trim().slice(0, 40)}"`;
    };
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('svg') || ['INPUT', 'SELECT', 'TEXTAREA', 'OPTION', 'BR'].includes(el.tagName)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'inline' || cs.display === 'none' || cs.position === 'fixed') continue;
      if (cs.overflowX === 'visible' && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2 && !inScroller(el)) {
        out.push(`${desc(el)} content ${el.scrollWidth}>${el.clientWidth}`);
      }
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > docW + 2 && !inScroller(el)) out.push(`${desc(el)} sticks out right ${Math.round(r.right)}>${docW}`);
    }
    return [...new Set(out)].slice(0, 12);
  });
  if (found.length) overflowReport.push({ label, url: page.url(), found });
}

async function snap(page, name, full = true) {
  await page.waitForTimeout(250);
  await overflow(page, name);
  visited.add(new URL(page.url()).pathname);
  await page.screenshot({ path: `${S}${String(++shot).padStart(2, '0')}-${name}.png`, fullPage: full });
}

async function mk(opts = { viewport: { width: 1280, height: 900 } }) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && (allowHttp > 0 ? refusals : errors).push('console: ' + m.text()));
  page.on('response', async (r) => {
    if (r.status() < 400 || !r.url().includes('/api/')) return;
    const list = allowHttp > 0 ? refusals : errors;
    list.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()} ${(await r.text().catch(() => '')).slice(0, 160)}`);
  });
  return page;
}

/** Runs one part of the click-through; a failure is reported and the rest still runs. */
async function step(name, fn) {
  try { await fn(); } catch (e) {
    const at = (e.stack ?? '').split('\n').find((l) => l.includes('e2e.cjs:'))?.match(/e2e\.cjs:(\d+)/)?.[1];
    errors.push(`step "${name}" failed${at ? ` (line ${at})` : ''}: ${e.message.split('\n')[0]}`);
    for (const ctx of browser.contexts()) for (const pg of ctx.pages()) await pg.screenshot({ path: `${S}FAIL-${name.replace(/\W+/g, '_')}-${Math.random().toString(36).slice(2, 5)}.png`, fullPage: true }).catch(() => {});
  }
}

/** Does something the server must refuse, and checks the refusal is shown on screen. */
async function refusal(page, fn, re) {
  allowHttp++;
  try {
    await fn();
    const alert = page.locator('.alert.error').first();
    await alert.waitFor({ timeout: 5000 });
    const text = await alert.innerText();
    if (!re.test(text)) errors.push(`Refusal message "${text}" does not match ${re}`);
  } finally { await page.waitForTimeout(300); allowHttp--; }
}

const okAlert = (page, re) => page.locator('.alert.ok', { hasText: re }).first().waitFor({ timeout: 5000 });

const pick = async (scope, re) => {
  const pg = typeof scope.page === 'function' ? scope.page() : scope;
  const sel = scope.locator('select').filter({ has: pg.locator('option', { hasText: re }) }).first();
  const val = await sel.locator('option', { hasText: re }).first().getAttribute('value');
  await sel.selectOption(val);
};

/** After "Roll <category>" (a random Primary skill): keep the first of the two rolled skills (the same one twice is gained at once). */
/** Opens a skill picker, hovers a skill to check its rule text shows in the list, and takes it. */
async function pickSkill(picker, shotName) {
  const page = picker.page();
  await picker.locator('.sp-trigger').click();
  const opts = picker.locator('.sp-opt');
  await opts.first().waitFor();
  const target = (await opts.count()) > 1 ? opts.nth(1) : opts.first();
  const name = (await target.locator('span').first().innerText()).trim();
  await target.hover();
  const preview = picker.locator('.sp-preview');
  const text = (await preview.innerText()).trim();
  if (!text.startsWith(name) || text.length < name.length + 15) errors.push(`Skill picker: hovering ${name} shows "${text.slice(0, 60)}" instead of its rule text`);
  if (shotName) await snap(page, shotName, false);
  await target.click();
  await picker.locator('.sp-chosen').waitFor();
  return name;
}

/** Moves the selected player: a click on the square shows the move, a second click on it confirms (like a double-click). */
async function moveTo(page, square) {
  const sq = page.locator(`.sq[aria-label="Square ${square}"]`);
  await sq.click({ force: true });
  await page.waitForSelector('.confirm-bar:has-text("Confirm move")', { timeout: 4000 }).catch(() => {});
  await sq.click({ force: true });
  await page.waitForTimeout(250);
}

async function keepRolledSkill(page, shotName) {
  const take = page.locator('.modal button', { hasText: /^Take [A-Z]/ }).first();
  for (let i = 0; i < 40; i++) {
    if (await take.count()) { if (shotName) await snap(page, shotName, false); await take.click(); break; }
    if (!(await page.locator('.modal').count())) break;
    await page.waitForTimeout(200);
  }
  await page.waitForSelector('.modal', { state: 'detached' });
}

async function register(page, name, pin) {
  await page.goto(B);
  await page.click('button:has-text("New coach")');
  await page.fill('form input >> nth=0', name);
  await page.fill('input[type=password] >> nth=0', pin);
  await page.fill('input[type=password] >> nth=1', pin);
  await page.click('button:has-text("Create coach")');
  await page.waitForSelector('nav');
}

async function login(page, name, pin) {
  await page.goto(B);
  await page.selectOption('form select', name);
  await page.fill('input[type=password]', pin);
  await page.click('button:has-text("Enter the stadium")');
  await page.waitForSelector('nav');
}

async function draft(page, { ruleset, roster, name, hires, rerolls = 0, tag }) {
  await page.goto(B + '/teams/new');
  await page.waitForTimeout(400);
  if (await page.locator('text=Choose a ruleset').count()) {
    if (tag) await snap(page, `${tag}-ruleset-pick`);
    await page.click(`button.card:has(.title:text-is("${ruleset}"))`);
  }
  if (tag) await snap(page, `${tag}-roster-pick`);
  await page.click(`button.team-card:has(.title:text-is("${roster}"))`);
  await page.click('button[aria-label="Random team name"]');
  await page.fill('input[placeholder="e.g. The Reikland Reavers"]', name);
  for (const [pos, n] of hires) for (let i = 0; i < n; i++) await page.click(`button[aria-label="Hire ${pos}"]`);
  for (let i = 0; i < rerolls; i++) await page.click('button[aria-label="More Team re-rolls"]');
  await page.click('button[aria-label="Random name for player 1"]');
  if (await page.locator('input[name=veteran]').count()) await page.locator('input[name=veteran]').last().check();
  if (tag) await snap(page, `${tag}-draft`);
  await page.click('button:has-text("Found the team")');
  await page.waitForURL(/\/teams\/\d+$/);
  return Number(page.url().split('/').pop());
}

async function newComp(page, { name, format, ruleset, tag, perCoach }) {
  await page.goto(B + '/competitions');
  await page.click('button:has-text("New competition")');
  await page.fill('.modal input >> nth=0', name);
  // the format is a ready-made template card
  const template = { League: 'League', Knockout: 'Knockout cup', 'Open ladder': 'Open league' }[format] ?? format;
  await page.click(`.modal .template .title:text-is("${template}")`);
  await pick(page.locator('.modal'), new RegExp(`^${ruleset.replace(/[+()]/g, '\\$&')}`));
  if (perCoach != null) await page.locator('.modal .field', { hasText: 'Teams per coach' }).locator('input').fill(String(perCoach));
  if (tag) await snap(page, `${tag}-comp-form`, false);
  await page.click('.modal button:has-text("Create competition")');
  await page.waitForURL(/\/competitions\/\d+$/);
  return Number(page.url().split('/').pop());
}

async function join(page, compId, teamRe) {
  await page.goto(`${B}/competitions/${compId}`);
  await pick(page.locator('.join-panel'), teamRe);
  await page.click('.join-panel button:has-text("Join")');
  await page.waitForTimeout(500);
}

async function playFirstFixture(page, compId, tag, { tds = 2 } = {}) {
  await page.goto(`${B}/competitions/${compId}`);
  await page.click('.tabs button:has-text("Fixtures")');
  await page.click('a.fixture >> nth=0');
  await page.waitForURL(/\/matches\/\d+$/);
  await page.waitForSelector('text=Fan attendance');
  await snap(page, `${tag}-match-form`);
  // game night: fans, weather, inducements (the commissioner may act for both teams), kick-offs
  const gn = page.locator('.game-night');
  // the panel re-renders after each roll, so a button seen a moment ago may already be gone
  const gnClick = async (btn) => {
    await btn.click({ timeout: 3000 }).catch(() => {});
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(250);
  };
  for (let i = 0; i < 6 && await gn.locator('button:has-text("Roll D3")').count(); i++) await gnClick(gn.locator('button:has-text("Roll D3")').first());
  // (a fixture played again after a rejected report keeps its pre-game rolls)
  if (await gn.locator('button:has-text("Roll 2D6")').count()) await gnClick(gn.locator('button:has-text("Roll 2D6")'));
  const prayers = gn.locator('.gn-buys tr', { hasText: 'Prayers to Nuffle' }).locator('input');
  if (await prayers.count() && await prayers.last().isEditable()) {
    // the team with petty cash buys a Prayer; the higher-CTV team locks in first
    await prayers.last().fill('1');
    await gnClick(gn.locator('.gn-side').last().locator('button:has-text("Save")'));
  }
  for (let i = 0; i < 2; i++) {
    const lock = gn.locator('.gn-side button:has-text("Lock in"):not([disabled])').first();
    if (await lock.count()) await gnClick(lock);
  }
  await gnClick(gn.locator('button:has-text("Roll kick-off")'));
  await gnClick(gn.locator('button:has-text("Roll kick-off")'));
  if (!(await gn.locator('.gn-kickoffs li').count())) errors.push('Kick-off results not shown');
  await snap(page, `${tag}-game-night`);
  const form = page.locator('section.panel:not(.game-night)');
  if ((await form.nth(0).locator('input.num').nth(0).inputValue()) === '0') errors.push('Fan Factor not copied from game night');
  // home side: first player scores, second causes a casualty
  const home = form.nth(1);
  const row = (n) => home.locator('tbody tr').nth(n);
  await row(0).locator('input.num').nth(0).fill(String(tds));
  await row(1).locator('input.num').nth(1).fill('1');
  await home.locator('button:has-text("Random MVP")').click();
  const away = form.nth(2);
  await away.locator('button:has-text("Random MVP")').click();
  await away.locator('tbody tr').nth(0).locator('select').selectOption({ index: 1 });
  // post-game dice
  for (const b of await page.locator('button[aria-label="Roll D6"]').all()) await b.click();
  await snap(page, `${tag}-match-filled`);
  await page.click('button:has-text("Submit result")');
  await page.waitForSelector('text=Result submitted');
  await snap(page, `${tag}-match-submitted`);
  return page.url();
}

let browser;
(async () => {
  browser = await chromium.launch();

  // ---------------------------------------------------------- commissioner
  const a = await mk();
  await a.goto(B);
  await snap(a, 'login');
  await register(a, 'Gabe', '1234');
  await snap(a, 'dashboard-empty');

  // rulesets: browse, open each preset, create a hybrid and edit it
  await a.click('nav >> text=Rulesets');
  await snap(a, 'rulesets');
  for (let i = 1; i <= 3; i++) { await a.goto(`${B}/rulesets/${i}`); await snap(a, `ruleset-${i}`); }
  await a.goto(`${B}/rulesets`);
  await a.click('button:has-text("New ruleset")');
  await a.fill('.modal input[placeholder^="e.g."]', 'House Sevens with Classic injuries');
  await snap(a, 'ruleset-new-modal', false);
  await a.click('.modal button:has-text("Create and edit")');
  await a.waitForURL(/\/rulesets\/\d+/);
  const houseRuleset = a.url();
  await a.waitForTimeout(400);
  if (await a.locator('button:has-text("Edit")').count()) await a.click('button:has-text("Edit")');
  await snap(a, 'ruleset-editor');
  await a.click('button:has-text("Save ruleset") >> nth=0');
  await a.waitForTimeout(400);
  await snap(a, 'ruleset-saved');
  await a.click('button:has-text("Archive")');
  await a.waitForTimeout(300);
  await a.click('button:has-text("Restore")');
  await a.waitForTimeout(300);

  // teams
  const gHuman = await draft(a, { ruleset: 'Sevens + BB2025 progression', roster: 'Human', name: 'Reikland Reavers 7s', tag: 'g1', rerolls: 1,
    hires: [['Human Blitzer', 2], ['Human Thrower', 1], ['Human Catcher', 1], ['Human Lineman', 3]] });
  await snap(a, 'team-new');
  const gDwarf = await draft(a, { ruleset: 'Official Sevens', roster: 'Dwarf', name: 'Grudgebearers',
    hires: [['Dwarf Blitzer', 1], ['Dwarf Runner', 1], ['Dwarf Lineman', 5]] });

  const compSpp = await newComp(a, { name: 'Winter Sevens League', format: 'League', ruleset: 'Sevens + BB2025 progression', tag: 'c1' });
  await snap(a, 'comp-new');
  const compOff = await newComp(a, { name: 'Official Sevens Cup', format: 'Knockout', ruleset: 'Official Sevens', perCoach: 2 });
  await join(a, compSpp, /Reikland/);
  await join(a, compOff, /Grudgebearers/);

  // ---------------------------------------------------------- second coach
  const b = await mk();
  await register(b, 'Sam', '5678');
  const sOrc = await draft(b, { ruleset: 'Sevens + BB2025 progression', roster: 'Orc', name: 'Gouged Eye 7s', rerolls: 1,
    hires: [['Orc Blitzer', 2], ['Big Un Blocker', 1], ['Orc Lineman', 4]] });
  const sSkaven = await draft(b, { ruleset: 'Official Sevens', roster: 'Skaven', name: 'Skavenblight Scramblers',
    hires: [['Gutter Runner', 1], ['Skaven Blitzer', 1], ['Skaven Thrower', 1], ['Skaven Clanrat', 4]] });
  const sClassic = await draft(b, { ruleset: 'Classic BB2025 (11s)', roster: 'Orc', name: 'Classic Orcs', tag: 'classic',
    hires: [['Orc Blitzer', 2], ['Big Un Blocker', 2], ['Orc Thrower', 2], ['Orc Lineman', 5]], rerolls: 2 });
  await snap(b, 'team-classic');
  // the classic team must not be offered to the SPP league
  await b.goto(`${B}/competitions/${compSpp}`);
  await b.waitForSelector('.join-panel');
  if (!(await b.locator('.join-panel', { hasText: 'Classic Orcs' }).count())) errors.push('No ruleset mismatch hint for Classic Orcs');
  await snap(b, 'comp-join-hint');
  await join(b, compSpp, /Gouged/);
  await join(b, compOff, /Skavenblight/);
  await b.goto(`${B}/competitions`);
  await snap(b, 'competitions');

  // ---------------------------------------------------------- start + play the SPP league
  await a.goto(`${B}/competitions/${compSpp}`);
  await a.click('button:has-text("Start & generate fixtures")');
  await a.waitForTimeout(500);
  await snap(a, 'comp-started');
  const m1 = await playFirstFixture(a, compSpp, 'spp', { tds: 3 });
  await b.goto(m1);
  await b.click('button:has-text("Confirm result")');
  await b.waitForSelector('text=Full time');
  await snap(b, 'match-confirmed');

  // level up on the Human team
  await a.goto(`${B}/teams/${gHuman}`);
  await a.waitForSelector('text=Team value');
  await snap(a, 'team-after-match');
  const lvl = a.locator('button.level-up').first();
  if (await lvl.count()) {
    await lvl.click();
    await snap(a, 'advance-modal', false);
    await a.locator('.modal button.primary', { hasText: /^\s*Roll (?!D8)/ }).first().click(); // the first Primary category
    await keepRolledSkill(a);
  } else errors.push('No level-up button after a 3 TD game');
  // tabs
  for (const t of ['Matches', 'Stats', 'History', 'Notes']) { await a.click(`.tabs button:has-text("${t}")`); await snap(a, `team-tab-${t.toLowerCase()}`); }
  await a.click('.tabs button:has-text("Notes")');
  await a.fill('textarea', 'Reavers: the pride of the Reikland.');
  await a.click('button:has-text("Save notes")');
  await a.click('.tabs button:has-text("Roster")');
  // modals
  await a.click('button:has-text("Hire player")');
  await a.click('.modal button[aria-label="Random name"] >> nth=0');
  await snap(a, 'hire-modal', false);
  await a.locator('.modal .hire-row', { hasText: 'Human Lineman' }).locator('button.primary').click();
  await a.waitForTimeout(400);
  await a.click('button.pname >> nth=0');
  await snap(a, 'player-card', false);
  await a.click('.modal button[aria-label="Close"]');
  await a.click('button:has-text("Edit") >> nth=0');
  await a.click('.modal button[aria-label="Random name"]');
  // the number box takes one or two digits, and says when one is blank or taken
  await a.fill('.modal input[aria-label="Shirt number"]', '');
  await a.waitForSelector('.modal .number-problem:has-text("Needs a number")');
  if (!(await a.locator('.modal button:has-text("Save")').isDisabled())) errors.push('A player can be saved without a number');
  await a.fill('.modal input[aria-label="Shirt number"]', '00');
  await snap(a, 'edit-player', false);
  await a.click('.modal button:has-text("Save")');
  await a.waitForTimeout(300);
  await a.click('button:has-text("Name & colours")');
  await a.locator('.modal input[type=color]').first().fill('#1d3f8f');
  await snap(a, 'identity-modal', false);
  await a.click('.modal button:has-text("Save")');
  await a.waitForTimeout(400);
  await a.click('button:has-text("Friendly")');
  await snap(a, 'friendly-modal', false);
  await a.click('.modal button[aria-label="Close"]');
  await a.click('button:has-text("Adjust")');
  await snap(a, 'adjust-modal', false);
  await a.fill('.modal input.num >> nth=0', '50');
  await a.click('.modal button:has-text("Apply team changes")');
  await a.waitForTimeout(300);
  await a.click('.modal button[aria-label="Close"]');
  await a.click('button:has-text("Re-draft for a new season")');
  await snap(a, 'redraft-modal', false);
  await a.click('.modal button[aria-label="Close"]');
  if (await a.locator('button:has-text("Buy"):not([disabled])').count()) await a.click('button:has-text("Buy")');
  await a.waitForTimeout(300);
  await snap(a, 'team-final');

  // ---------------------------------------------------------- crest builder
  const teamUrl = a.url();
  await a.click('.page-head a.crest-edit');
  await a.waitForSelector('.cb-stage');
  await a.click('.cb-opt[title="Round"]');
  await a.click('.cb-opt[title="Plain"]');
  await a.click('button[aria-label="Field: Black"]');
  await a.click('button[aria-label="Emblem colour: Black"]');
  await a.waitForSelector('.cb-controls .alert:has-text("hard to see")');
  await a.click('button:has-text("Pick a clearer colour")');
  await a.waitForSelector('.cb-controls .alert:has-text("hard to see")', { state: 'detached' });
  await a.click('button:has-text("Surprise me")');
  await a.click('.cb-opt[title="Saltire"]');
  await a.click('.cb-opt[title="Skull"]');
  await a.fill('.cb-sliders input[type=range] >> nth=0', '120');
  await a.locator('.cb-swatch.custom input').first().fill('#3a6b8c');
  await snap(a, 'crest-builder');
  await a.click('button:has-text("Save crest")');
  await a.waitForURL(teamUrl);
  await a.waitForSelector('.page-head a.crest-edit svg');
  await snap(a, 'team-with-crest', false);

  // ---------------------------------------------------------- team image upload
  const img = S + 'upload-src.png';
  await a.screenshot({ path: img, clip: { x: 40, y: 60, width: 320, height: 240 } });
  await a.click('button:has-text("Name & colours")');
  await a.setInputFiles('.modal input[type=file]', img);
  await a.waitForSelector('.modal .crest-img img');
  await a.waitForTimeout(600);
  await snap(a, 'identity-image', false);
  await a.click('.modal button[aria-label="Close"]');
  await a.waitForSelector('.page-head .crest-img img');
  await snap(a, 'team-with-image', false);

  // ---------------------------------------------------------- virtual pitch (friendly, two coaches)
  await a.click('button:has-text("Friendly")');
  await pick(a.locator('.modal'), /Gouged Eye/);
  await a.click('.modal button:has-text("Create match")');
  await a.waitForURL(/\/matches\/\d+$/);
  await snap(a, 'friendly-match');
  await a.click('a:has-text("Play online")');
  await a.waitForSelector('.pitch .piece');
  const boardUrl = a.url();
  await snap(a, 'board-start');
  // the teams come lined up: every circle already has a player
  if (await a.locator('.pitch .piece.empty').count()) errors.push('A new pitch has circles without players');
  if (await a.locator('.lineup-swap[open]').count()) errors.push('The swap-players list is open on a lined-up pitch');
  await a.locator('.piece.mine').first().click();
  await a.waitForSelector('.piece-panel');
  await snap(a, 'board-selected', false);
  // a move waits for Confirm: the player shows where they would go, and nothing is sent yet
  const before = await a.locator('.piece.selected').getAttribute('style');
  await a.locator('.sq[aria-label="Square 9, 6"]').click({ force: true });
  await a.waitForSelector('.ghost-piece');
  await a.waitForSelector('.confirm-bar:has-text("Confirm move")');
  await snap(a, 'board-confirm-move', false);
  if ((await a.locator('.piece.selected').getAttribute('style')) !== before) errors.push('A move happened before it was confirmed');
  await a.click('.confirm-bar button:has-text("Confirm move")');
  // then a quick Undo for a few seconds: it takes the move back
  await a.waitForSelector('.confirm-bar:has-text("Moved")');
  await snap(a, 'board-quick-undo', false);
  await a.click('.confirm-bar button:has-text("Undo")');
  await a.waitForSelector('.log-list li:has-text("undid their last change")');
  await a.locator('.piece.mine').first().click();
  await moveTo(a, '9, 6');
  await a.locator('.piece.mine').first().hover();
  await a.waitForSelector('.hover-card table.stat-table');
  if ((await a.locator('.hover-card .stat-table th').count()) !== 5) errors.push('Pitch hover card has no MA ST AG PA AV table');
  await snap(a, 'board-hover', false);
  // two coaches: the dice and turns wait until both press Start the match
  if (!(await a.locator('.start-gate').count())) errors.push('No start check on a pitch between two coaches');
  if (await a.locator('.dice-buttons button:has-text("2 Block")').count()) errors.push('The dice work before both coaches started the match');
  await a.click('.start-gate button:has-text("Start the match")');
  await a.waitForSelector('.sg-side.is-ready');
  await snap(a, 'board-start-gate', false);
  const b2 = await mk();
  await login(b2, 'Sam', '5678');
  await b2.goto(boardUrl);
  await b2.waitForSelector('.pitch .piece');
  await b2.waitForSelector('.start-gate .sg-side.is-ready');
  await b2.click('.start-gate button:has-text("Start the match")');
  await a.waitForSelector('.start-gate', { state: 'detached', timeout: 6000 });
  await a.click('.dice-buttons button:has-text("2 Block")');
  await a.click('.dice-buttons button:has-text("D6") >> nth=0');
  await a.waitForTimeout(300);
  if (await b2.locator('button:has-text("End turn")').count()) errors.push('Away coach can end the home turn');
  await a.click('button:has-text("End turn")');
  await b2.waitForSelector('button:has-text("End turn")', { timeout: 6000 });
  await b2.locator('.piece.mine').nth(2).click();
  await b2.click('.piece-panel button:has-text("Prone")');
  await b2.locator('.piece.mine').nth(1).click();
  await b2.click('.piece-panel button:has-text("To KO")');
  await b2.click('.piece-panel button[aria-label="Deselect"]').catch(() => {});
  await b2.click('.dice-buttons button:has-text("Scatter")');
  await b2.fill('input[aria-label="Message"]', 'Your Blitzer is going down.');
  await b2.click('.board-log button:has-text("Send")');
  await b2.click('button:has-text("End turn")');
  await a.waitForSelector('button:has-text("End turn")', { timeout: 6000 });
  // ball: hand it to a home player, then move the carrier
  await a.locator('.piece.mine').nth(3).click();
  await a.click('.piece-panel button:has-text("Give ball")');
  await a.waitForSelector('.piece .carry');
  await moveTo(a, '8, 2');
  // a touchdown: the scoring coach confirms it, then the other coach confirms it happened; the board resets for a new drive
  await a.locator('.piece .carry').locator('xpath=..').click({ button: 'right' });
  await a.click('.piece-menu button:has-text("Touchdown")');
  await a.waitForSelector('.confirm-bar.td');
  await snap(a, 'board-confirm-td', false);
  await a.click('.confirm-bar button:has-text("Touchdown!")');
  await a.waitForSelector('.ac-row:has-text("waiting for")');
  await b2.waitForSelector('.ac-row button:has-text("Confirm")', { timeout: 6000 });
  await snap(b2, 'board-opponent-confirms', false);
  if (await a.locator('.ac-row button:has-text("Confirm")').count()) errors.push('The scoring coach can confirm their own touchdown');
  await b2.click('.ac-row button:has-text("Confirm")');
  await a.waitForSelector('.drive-setup', { timeout: 6000 });
  await snap(a, 'board-new-drive', false);
  if (await a.locator('.piece .carry').count()) errors.push('The ball is still held after a touchdown');
  await b2.click('.drive-setup button:has-text("Roll the kick-off")');
  await a.waitForSelector('.drive-setup', { state: 'detached', timeout: 6000 });
  await a.click('button[aria-label="Home touchdown"]');
  await a.click('button[aria-label="Use a home re-roll"]');
  await a.waitForTimeout(1800);
  await snap(a, 'board-home');
  await b2.waitForTimeout(1800);
  await snap(b2, 'board-away');
  const score = await b2.locator('.bh-score span').innerText();
  // two touchdowns: the confirmed one (for whichever team carried the ball) and the home one from the score button
  if ((score.match(/\d+/g) ?? []).reduce((n, d) => n + Number(d), 0) !== 2) errors.push(`Away coach does not see both touchdowns (score "${score}")`);
  if (!(await b2.locator('.log-list li', { hasText: 'Your Blitzer is going down' }).count())) errors.push('Chat message missing');
  // the open-match bar: on every page but the pitch, and it leads back to the pitch
  await a.goto(`${B}/teams`);
  const boardPath = new URL(boardUrl).pathname;
  await a.waitForSelector(`.live-bar a[href="${boardPath}"]:has-text("Your match is live")`, { timeout: 25000 });
  await snap(a, 'live-bar', false);
  await a.click(`.live-bar a[href="${boardPath}"]`);
  await a.waitForSelector('.pitch .piece');
  if (await a.locator('.live-bar').count()) errors.push('The open-match bar shows on the pitch itself');
  // phone view of the pitch
  const ph = await mk({ ...devices['iPhone 13'] });
  await login(ph, 'Sam', '5678');
  await ph.goto(boardUrl);
  await ph.waitForSelector('.pitch .piece');
  await overflow(ph, 'phone board');
  await ph.screenshot({ path: `${S}m-board.png`, fullPage: true });

  // ---------------------------------------------------------- Official Sevens knockout
  await a.goto(`${B}/competitions/${compOff}`);
  await a.click('button:has-text("Start & generate fixtures")');
  await a.waitForTimeout(500);
  const m2 = await playFirstFixture(a, compOff, 'sevens', { tds: 2 });
  await b.goto(m2);
  await b.click('button:has-text("Confirm result")');
  await b.waitForSelector('text=Full time');
  await a.goto(`${B}/teams/${gDwarf}`);
  await a.waitForSelector('text=Team value');
  await snap(a, 'sevens-team-token');
  if (await a.locator('button:has-text("Primary route")').count()) {
    await a.click('button:has-text("Primary route")');
    await a.locator('.level-panel select').first().selectOption({ index: 1 });
    for (let i = 0; i < 3; i++) await pickSkill(a.locator('.level-panel .skill-picker').nth(i), i === 0 ? 'sevens-skill-text' : undefined);
    await snap(a, 'sevens-primary');
    await a.click('button:has-text("Roll D3")');
    await a.waitForTimeout(500);
    await snap(a, 'sevens-after');
  } else errors.push('No Sevens advancement panel on the Official Sevens winner/loser');
  await a.goto(`${B}/competitions/${compOff}`);
  await a.click('.tabs button:has-text("Leaderboards")');
  await snap(a, 'comp-leaders');
  await a.goto(`${B}/competitions/${compSpp}`);
  await snap(a, 'comp-standings');
  await a.click('.tabs button:has-text("Leaderboards")');
  await snap(a, 'comp-spp-leaders');


  // ---------------------------------------------------------- every other button
  // Each step stands alone: a failure is reported and the rest still run.
  let gRats, ownBoard, voidBoard;

  await step('login refusal and log out', async () => {
    const p = await mk();
    await p.goto(B);
    await refusal(p, async () => {
      await p.selectOption('form select', 'Gabe');
      await p.fill('input[type=password]', '0000');
      await p.click('button:has-text("Enter the stadium")');
    }, /PIN/i);
    await snap(p, 'login-refused', false);
    await login(p, 'Gabe', '1234');
    await p.click('header button:has-text("Log out")');
    await p.waitForSelector('button:has-text("Enter the stadium")');
    await p.context().close();
  });

  await step('team builder: back buttons, colours, remove, fewer re-rolls', async () => {
    await a.goto(B + '/teams/new');
    await a.click('button.card:has(.title:text-is("Official Sevens"))');
    await a.click('button:has-text("Change ruleset")');
    await a.click('button.card:has(.title:text-is("Official Sevens"))');
    await a.click('button.team-card:has(.title:text-is("Dwarf"))');
    await a.click('button:has-text("Change team type")');
    await a.click('button.team-card:has(.title:text-is("Skaven"))');
    await a.locator('input[aria-label="Primary colour"]').fill('#2a7a3a');
    await a.click('button:text-is("Default")');
    await a.fill('input[placeholder="e.g. The Reikland Reavers"]', 'Undercity Runners');
    for (const [pos, n] of [['Gutter Runner', 1], ['Skaven Blitzer', 1], ['Skaven Thrower', 1], ['Skaven Clanrat', 5]]) for (let i = 0; i < n; i++) await a.click(`button[aria-label="Hire ${pos}"]`);
    await a.click('button[aria-label="Remove Skaven Clanrat"]');
    await a.click('button[aria-label="More Team re-rolls"]');
    await a.click('button[aria-label="Fewer Team re-rolls"]');
    await a.fill('input[aria-label="Name of player 1"]', 'Skritt Quicktail');
    // shirt numbers at the draft: 0 and 00 are both fine; a clash shows at once and blocks founding the team
    await a.fill('input[aria-label="Number of player 1"]', '0');
    await a.fill('input[aria-label="Number of player 2"]', '0');
    await a.waitForSelector('.squad-row .number-problem:has-text("Taken")');
    if (!(await a.locator('button:has-text("Found the team")').isDisabled())) errors.push('A team with two players wearing the same number can be founded');
    await snap(a, 'draft-number-clash', false);
    await a.fill('input[aria-label="Number of player 2"]', '00');
    await a.waitForFunction(() => !document.querySelector('.squad-row .number-problem'));
    if (await a.locator('input[name=veteran]').count()) await a.locator('input[name=veteran]').last().check();
    await a.click('button:has-text("Found the team")');
    await a.waitForURL(/\/teams\/\d+$/);
    gRats = Number(a.url().split('/').pop());
    await a.waitForSelector('table.roster');
    const nums = await a.locator('table.roster tbody td.rc-num').allInnerTexts();
    if (!nums.includes('0') || !nums.includes('00')) errors.push(`The draft's numbers 0 and 00 did not reach the roster (${nums.join(', ')})`);
    await a.waitForSelector('text=Team value');
    if (!(await a.locator('text=Skritt Quicktail').count())) errors.push('Typed player name not saved');
  });

  await step('board: both sides, every control', async () => {
    await a.goto(`${B}/teams/${gRats}`);
    await a.click('button:has-text("Friendly")');
    await pick(a.locator('.modal'), /Grudgebearers/);
    await a.click('.modal button:has-text("Create match")');
    await a.waitForURL(/\/matches\/\d+$/);
    await a.click('a:has-text("Play online")');
    await a.waitForSelector('.acting-as');
    ownBoard = a.url();
    await snap(a, 'board-both-sides', false);
    await a.click('.acting-as button:has-text("Grudgebearers")');
    await a.click('summary:has-text("Swap players")');
    // a reserve circle: add it, select it from the line-up, remove it
    const before = await a.locator('.lineup-row').count();
    await a.click('button:has-text("+ Reserve circle")');
    await a.waitForFunction((n) => document.querySelectorAll('.lineup-row').length === n + 1, before);
    await a.locator('.lineup-row').last().locator('button').click();
    await a.click('.piece-panel button:has-text("Remove circle")');
    await a.waitForFunction((n) => document.querySelectorAll('.lineup-row').length === n, before);
    // line-up select: swap the first circle's player
    await a.locator('.lineup-row select').first().selectOption({ index: 0 });
    await a.click('button:has-text("Fill the empty circles")');
    await a.click('.acting-as button:has-text("Follow the turn")');
    // status buttons, dugout boxes, back onto the pitch
    await a.locator('.piece.mine').first().click();
    await a.click('.piece-panel button:has-text("Stunned")');
    await a.click('.piece-panel button:has-text("Standing")');
    await a.click('.piece-panel button:has-text("To Reserves")');
    await a.click('.piece-panel button:has-text("To Casualties")');
    await moveTo(a, '3, 2');
    // move then undo, then reset formation
    await a.locator('.piece.mine').nth(1).click();
    await moveTo(a, '4, 2');
    await a.click('.piece-panel button[aria-label="Deselect"]');
    await a.click('button:text-is("Undo")');
    await a.click('button:has-text("Reset formation")');
    // the ball: give it, pick it up from the carrier, drop it, cancel, take it off
    await a.locator('.piece.mine').nth(2).click();
    await a.click('.piece-panel button:has-text("Give ball")');
    await a.click('.piece-panel button[aria-label="Deselect"]');
    await a.locator('.piece .carry').click();
    await a.locator('.sq[aria-label="Square 5, 3"]').click({ force: true });
    await a.locator('button[aria-label="The ball"]').click();
    await a.click('.board-side button:text-is("Cancel")');
    await a.locator('button[aria-label="The ball"]').click();
    await a.click('button:has-text("Take it off the pitch")');
    await a.waitForFunction(() => !document.querySelector('button[aria-label="The ball"]'));
    // re-rolls, score, every die
    await a.click('button[aria-label="Add a home re-roll"]');
    await a.click('button[aria-label="Use a home re-roll"]');
    await a.click('button[aria-label="Away touchdown"]');
    for (const d of await a.locator('.dice-buttons:not(.game-buttons) button').all()) await d.click();
    await a.click('.game-buttons button:text-is("Weather")'); // the other game rolls are in the pitch suite
    // turn and half controls
    await a.click('summary:has-text("Turn & half controls")');
    await a.click('button:has-text("Away team\'s turn")');
    await a.click('button:has-text("Home team\'s turn")');
    await a.click('button[aria-label="Home touchdown"]');
    await a.click('button:has-text("Remove one of your TDs")');
    await a.click('button:has-text("Next half")');
    await a.waitForSelector('.bh-turn:has-text("Half 2")');
    await snap(a, 'board-controls');
    const log = await a.locator('.log-list li').count();
    if (log < 15) errors.push(`Board log has only ${log} entries after every control was used`);
    // a third party only watches
    await b.goto(ownBoard);
    await b.waitForSelector('text=You are watching');
    if (await b.locator('.dice-buttons').count()) errors.push('A spectator can roll dice');
  });

  await step('lending a team: one coach\'s two teams meet, one is lent, handed back and taken back', async () => {
    await a.goto(`${B}/teams/${gRats}`);
    await a.click('button:has-text("Friendly")');
    await pick(a.locator('.modal'), /Grudgebearers/);
    await a.click('.modal button:has-text("Create match")');
    await a.waitForURL(/\/matches\/\d+$/);
    const lentUrl = a.url();
    await a.waitForSelector('.loan-panel:has-text("You coach both teams")');
    await a.locator('.loan-panel select').nth(1).selectOption({ label: 'Sam' });
    await a.locator('.loan-panel button:text-is("Lend")').nth(1).click();
    await a.waitForSelector('.sb-coach:has-text("played by Sam (lent)")');
    await snap(a, 'match-team-lent', false);
    // Sam sees it on the dashboard and on the match, and hands it back
    await b.goto(`${B}/`);
    await b.waitForSelector('.fixture:has-text("Sam (lent)"), :text("Sam (lent)")');
    await b.goto(lentUrl);
    await b.click('.loan-panel button:has-text("Hand it back")');
    await b.waitForSelector('.loan-panel', { state: 'detached' });
    // lend again and take it back
    await a.goto(lentUrl);
    await a.locator('.loan-panel select').first().selectOption({ label: 'Sam' });
    await a.locator('.loan-panel button:text-is("Lend")').first().click();
    await a.click('.loan-panel button:has-text("Take it back")');
    await a.waitForSelector('.loan-panel:has-text("You coach both teams")');
  });

  await step('board tools: star player points, moved, clock, zones, ruler, ball, report prefill', async () => {
    await a.goto(ownBoard);
    await a.waitForSelector('.acting-as');
    await a.click('.acting-as button:has-text("Follow the turn")');
    // right-click: a touchdown and a casualty go to the match report
    const home = a.locator('.piece.mine');
    await home.first().click({ button: 'right' });
    await a.waitForSelector('.piece-menu');
    await snap(a, 'board-menu', false);
    await a.click('.piece-menu button:has-text("Touchdown")');
    await a.click('.confirm-bar button:has-text("Touchdown!")');
    await a.waitForSelector('.spp-panel li');
    await a.waitForSelector('.drive-setup');
    await home.nth(1).click({ button: 'right' });
    await a.click('.piece-menu button:has-text("Casualty (killed)")');
    await home.nth(2).click({ button: 'right' });
    await a.keyboard.press('Escape');
    await a.waitForSelector('.piece-menu', { state: 'detached' });
    // the selected-player panel offers the same, and removes them again
    await home.nth(2).click();
    await a.click('.piece-panel button:has-text("Completed pass")');
    await a.waitForSelector('.piece-panel .event-list li');
    await a.click('.piece-panel .event-list button[aria-label^="Remove"]');
    await a.waitForFunction(() => !document.querySelector('.piece-panel .event-list li'));
    // moved: locked in place and drawn lighter, until the turn changes
    await a.click('.piece-panel button:has-text("Mark as moved")');
    await a.waitForSelector('.piece.moved');
    await refusal(a, () => moveTo(a, '2, 9'), /already moved/);
    await a.click('.piece-panel button[aria-label="Deselect"]');
    // a push: on your own turn you may move an opposing player
    const opp = a.locator('.piece:not(.mine)').first();
    await a.click('.acting-as button:has-text("Undercity Runners")');
    await a.click('.acting-as button:has-text("Follow the turn")');
    await opp.click({ button: 'right' });
    if (!(await a.locator('.piece-menu .pm-label:has-text("Status"), .piece-menu .pm-label:has-text("Block result")').count())) errors.push('No status choices in the right-click menu');
    await a.keyboard.press('Escape');
    // tackle zones, the range ruler, the clock
    await a.click('button:has-text("Tackle zones")');
    await a.waitForSelector('.tz');
    await a.click('button:has-text("Range ruler")');
    await home.nth(3).click();
    await a.locator('.sq[aria-label="Square 15, 6"]').hover({ force: true });
    await a.waitForSelector('.ruler-label');
    await a.locator('.sq[aria-label="Square 15, 6"]').click({ force: true });
    await a.waitForSelector('.log-list li:has-text("measured")');
    await snap(a, 'board-tools', false);
    await a.click('button:has-text("Clear ruler")');
    await a.click('button:has-text("Tackle zones")');
    await a.click('.turn-clock button:has-text("Clock")');
    await a.locator('.tc-settings select').selectOption('60');
    await a.waitForSelector('.log-list li:has-text("1:00")');
    await a.locator('.tc-settings input[type=checkbox]').click();
    await a.waitForSelector('.log-list li:has-text("ends the turn")');
    await a.click('.turn-clock button:has-text("Start")');
    await a.waitForSelector('.tc-time.run');
    await a.locator('.tc-settings select').selectOption('0');
    await a.click('.turn-clock button:has-text("Clock")');
    // ball tools: a loose ball bounces, scatters, deviates and is thrown in from the edge
    await home.nth(4).click();
    await a.click('.piece-panel button:has-text("Give ball")');
    await a.click('.piece-panel button:has-text("Prone")');
    await a.click('.piece-panel button[aria-label="Deselect"]');
    for (const t of ['Bounce', 'Scatter ×3', 'Deviate']) {
      await a.click(`.pitch-tools button:has-text("${t}")`);
      await a.waitForTimeout(250);
    }
    await a.locator('button[aria-label="The ball"]').click();
    await a.locator('.sq[aria-label="Square 6, 1"]').click({ force: true });
    await a.click('.pitch-tools button:has-text("Throw-in")');
    await a.waitForSelector('.log-list li:has-text("throw-in")');
    await a.click('button:has-text("End turn")');
    await a.waitForFunction(() => !document.querySelector('.piece.moved'));
    // the match page picks up what the pitch recorded
    await a.click('a:has-text("Match page & result")');
    await a.waitForSelector('text=Filled in from the virtual pitch');
    await a.waitForSelector('.pitch-check');
    await snap(a, 'match-from-pitch', false);
  });

  await step('practice pitch: one coach plays both sides', async () => {
    await a.goto(`${B}/`);
    await a.click('a:has-text("Practice pitch")');
    await a.waitForSelector('text=New practice pitch');
    await snap(a, 'practice-empty');
    await a.locator('#pr-home').selectOption({ index: 1 });
    await a.locator('#pr-away').selectOption({ index: 2 });
    await a.click('button:has-text("Set up the pitch")');
    await a.waitForURL(/\/practice\/\d+$/);
    await a.waitForSelector('text=Practice only');
    for (const i of [0, 1]) {
      await a.locator('.acting-as button').nth(i).click();
      const fill = a.locator('button:has-text("Fill the empty circles")');
      if (await fill.count()) await fill.click();
      await a.waitForTimeout(300);
    }
    await a.click('.acting-as button:has-text("Follow the turn")');
    await a.click('button:has-text("End turn")');
    await a.waitForSelector('.bh-side.away.active');
    await a.locator('.piece.mine').first().click({ button: 'right' });
    await a.click('.piece-menu button:has-text("Touchdown")');
    await a.click('.confirm-bar button:has-text("Touchdown!")');
    await a.waitForSelector('.bh-score span:has-text("1")');
    await snap(a, 'practice-board');
    // a second pitch, deleted again from the list (the first stays for the phone pass)
    await a.click('a:has-text("All practice pitches")');
    await a.locator('#pr-home').selectOption({ index: 2 });
    await a.locator('#pr-away').selectOption({ index: 2 });
    await a.click('button:has-text("Set up the pitch")');
    await a.waitForURL(/\/practice\/\d+$/);
    await a.click('a:has-text("All practice pitches")');
    await a.waitForFunction(() => document.querySelectorAll('.practice-list li').length === 2);
    await a.click('.practice-list li >> nth=0 >> button:has-text("Delete")');
    await a.waitForFunction(() => document.querySelectorAll('.practice-list li').length === 1);
  });

  await step('admin page: PINs, roles, league name, transfer, backup', async () => {
    await a.goto(B + '/admin');
    await a.fill('input[placeholder=current]', '1234');
    await a.fill('input[placeholder=new]', '4321');
    await a.click('button:has-text("Change PIN")');
    await okAlert(a, 'PIN changed');
    await a.fill('input[placeholder=current]', '4321');
    await a.fill('input[placeholder=new]', '1234');
    await a.click('button:has-text("Change PIN")');
    await a.waitForTimeout(400);
    const league = a.locator('.field', { hasText: 'League name' }).locator('input');
    await league.fill('Reikland Sevens Club');
    await league.blur();
    await okAlert(a, 'League settings saved');
    const samRow = a.locator('tr', { hasText: 'Sam' }).first();
    // the box follows the server, so wait for the reload rather than the click
    const role = samRow.locator('input[type=checkbox]');
    await role.click();
    await okAlert(a, 'Role updated');
    await a.waitForFunction((el) => el.checked, await role.elementHandle());
    await role.click();
    await a.waitForFunction((el) => !el.checked, await role.elementHandle());
    // resetting Sam's PIN ends Sam's sessions: Sam's open board must fall back to the login screen
    await b.goto(ownBoard);
    await b.waitForSelector('.pitch .piece');
    allowHttp++;
    try {
      await samRow.locator('input[placeholder="new PIN"]').fill('5678');
      await samRow.locator('button:has-text("Set")').click();
      await okAlert(a, 'PIN for Sam reset');
      await b.waitForSelector('button:has-text("Enter the stadium")', { timeout: 8000 });
    } finally { await b.waitForTimeout(300); allowHttp--; }
    await login(b, 'Sam', '5678');
    const classicRow = a.locator('tr', { hasText: 'Classic Orcs' });
    await pick(classicRow, /^Gabe$/);
    await okAlert(a, 'Team transferred');
    await pick(classicRow, /^Sam$/);
    await a.waitForTimeout(400);
    await snap(a, 'admin-used');
    const backup = await a.request.get(B + '/api/admin/backup');
    const data = await backup.json();
    if (!backup.ok() || !Array.isArray(data.teams) || data.teams.length < 5) errors.push('Backup download is missing teams');
    if (JSON.stringify(data).includes('pin_hash')) errors.push('Backup contains PIN hashes');
    const transferred = await (await a.request.get(`${B}/api/teams/${sClassic}`)).json();
    if (transferred.summary?.coachName !== 'Sam') errors.push(`Classic Orcs not handed back to Sam (coach ${transferred.summary?.coachName})`);
    // a coach without the commissioner role: account page only, wrong PIN refused
    await b.goto(B + '/admin');
    if (await b.locator('h2:has-text("Coaches")').count()) errors.push('A normal coach sees the coach list');
    await refusal(b, async () => {
      await b.fill('input[placeholder=current]', '9999');
      await b.fill('input[placeholder=new]', '1111');
      await b.click('button:has-text("Change PIN")');
    }, /PIN/i);
  });

  await step('ruleset editor: roster picks, save, delete', async () => {
    await a.goto(houseRuleset);
    await a.waitForTimeout(400);
    if (await a.locator('button:text-is("Edit")').count()) await a.click('button:text-is("Edit")');
    await a.click('button:has-text("Select all (then untick)")');
    await a.click('button:has-text("Allow all")');
    await a.click('button:has-text("Save ruleset") >> nth=0');
    await a.waitForTimeout(400);
    await a.click('button:text-is("Delete")');
    await a.waitForURL(/\/rulesets$/);
    gone.add(new URL(houseRuleset).pathname);
    if (await a.locator('text=House Sevens with Classic injuries').count()) errors.push('Deleted ruleset still listed');
  });

  await step('competitions: filters, edit, withdraw, report edit/reject/revert, finish, delete', async () => {
    await a.goto(B + '/competitions');
    for (const t of await a.locator('.tabs button').all()) await t.click();
    const c = await newComp(a, { name: 'Spring Sevens League', format: 'League', ruleset: 'Sevens + BB2025 progression' });
    await a.click('.page-head button:text-is("Edit")');
    await a.fill('.modal input >> nth=0', 'Spring Sevens League II');
    await a.click('.modal button:text-is("Save")');
    await a.waitForSelector('h1:has-text("Spring Sevens League II")');
    await join(a, c, /Reikland/);
    await join(b, c, /Gouged/);
    await b.click('button:has-text("Withdraw Gouged Eye 7s")');
    await b.waitForSelector('.join-panel');
    await join(b, c, /Gouged/);
    await a.goto(`${B}/competitions/${c}`);
    await a.click('button:has-text("Start & generate fixtures")');
    await a.waitForTimeout(500);
    const m = await playFirstFixture(a, c, 'spring', { tds: 1 });
    await a.click('button:has-text("Edit my report")');
    await a.click('button:has-text("Submit result")');
    await a.waitForSelector('text=Result submitted');
    await b.goto(m);
    await b.click('button:has-text("Reject / re-enter")');
    await b.waitForSelector('button:has-text("Submit result")');
    await playFirstFixture(a, c, 'spring2', { tds: 1 });
    await b.goto(m);
    await b.click('button:has-text("Confirm result")');
    await b.waitForSelector('text=Full time');
    await a.goto(m);
    await a.click('button:has-text("Revert result")');
    await a.waitForSelector('text=Result submitted');
    await a.click('button:has-text("Reject / re-enter")');
    await a.waitForSelector('button:has-text("Submit result")');
    voidBoard = m + '/board';
    await a.goto(`${B}/competitions/${c}`);
    await a.click('.page-head button:text-is("Finish")');
    await a.waitForSelector('.page-head :text("Finished")');
    await a.goto(m);
    await a.waitForSelector('text=This fixture was voided');
    await a.goto(voidBoard);
    await a.waitForSelector('text=read-only');
    await a.goto(`${B}/competitions/${c}`);
    await a.click('.page-head button:text-is("Delete")');
    await a.waitForURL(/\/competitions$/);
    for (const u of [`/competitions/${c}`, new URL(m).pathname, new URL(voidBoard).pathname]) gone.add(u);
  });

  await step('open ladder: arrange a match', async () => {
    const o = await newComp(a, { name: 'Open Challenge Ladder', format: 'Open ladder', ruleset: 'Sevens + BB2025 progression' });
    await join(a, o, /Reikland/);
    await join(b, o, /Gouged/);
    await a.goto(`${B}/competitions/${o}`);
    await a.click('.tabs button:has-text("Fixtures")');
    await a.locator('.card select').nth(0).selectOption({ index: 1 });
    await a.locator('.card select').nth(1).selectOption({ index: 1 });
    await a.click('.card button:has-text("Create")');
    await a.waitForURL(/\/matches\/\d+$/);
    await a.screenshot({ path: `${S}open-match.png` });
    await a.click('button:has-text("Remove match")');
    await a.waitForURL((u) => !/\/matches\//.test(u.pathname));
  });

  await step('competition designer: templates, stages, checks, walkover', async () => {
    await a.goto(B + '/competitions');
    await a.click('button:has-text("New competition")');
    await a.fill('.modal input >> nth=0', 'Pods and Bracket');
    await pick(a.locator('.modal'), /^Sevens \+ BB2025 progression/);
    await a.click('.modal .template .title:text-is("Groups + knockout")');
    if ((await a.locator('.modal .stage-card').count()) !== 2) errors.push('Groups + knockout should fill in two stages');
    await a.fill('.modal input[aria-label="Teams to check with"]', '6');
    await a.waitForSelector('.modal .alert.error:has-text("cannot fill 4 groups")');
    await a.locator('.modal .stage-card').first().locator('.field', { hasText: 'Groups' }).first().locator('input').fill('2');
    await a.waitForSelector('.modal .alert.ok:has-text("Works with 6 teams")');
    await a.click('.modal button:has-text("+ Add a stage")');
    if ((await a.locator('.modal .stage-card').count()) !== 3) errors.push('Adding a stage did not add one');
    await a.locator('.modal .stage-card').nth(2).locator('select[aria-label="Stage 3 type"]').selectOption('double_elim');
    await a.locator('.modal .stage-card').nth(2).locator('button:has-text("Remove")').click();
    await pick(a.locator('.modal'), /NAF tournaments/);
    await a.locator('.modal select[aria-label="Add a tie-breaker"]').selectOption('h2h');
    await a.click('.modal summary:has-text("Bonus points")');
    await a.locator('.modal .field', { hasText: 'Touchdowns needed' }).locator('input').fill('3');
    await a.locator('.modal .field', { hasText: /^Points for them/ }).first().locator('input').fill('1');
    await snap(a, 'comp-designer');
    await a.click('.modal button:has-text("Create competition")');
    await a.waitForURL(/\/competitions\/\d+$/);
    const id = Number(a.url().split('/').pop());
    await a.waitForSelector('.stage-summary li');
    await join(a, id, /Reikland/);
    await join(b, id, /Gouged/);
    await a.goto(`${B}/competitions/${id}`);
    await a.waitForSelector('.alert.warn:has-text("Not ready to start with 2 teams")');
    if (!(await a.locator('button:has-text("Start & generate fixtures")').isDisabled())) errors.push('Start should be disabled while the design does not fit the teams');
    await snap(a, 'comp-not-ready');
    // switch to a knockout, which two teams can play
    await a.click('.page-head button:text-is("Edit")');
    await a.click('.modal summary:has-text("ready-made format")');
    await a.click('.modal .template .title:text-is("Knockout cup")');
    await a.click('.modal button:has-text("Save")');
    await a.waitForTimeout(800);
    await a.click('button:has-text("Start & generate fixtures")');
    await a.waitForSelector('.bracket .tie-card');
    await snap(a, 'comp-bracket');
    await a.click('.tabs button:has-text("Fixtures")');
    await a.click('a.fixture >> nth=0');
    await a.waitForURL(/\/matches\/\d+$/);
    await a.waitForSelector('.alert:has-text("one game")');
    await a.locator('button:has-text("Walkover to")').first().click();
    await a.waitForSelector('text=Walkover recorded');
    await snap(a, 'match-walkover');
    await a.goto(`${B}/competitions/${id}`);
    await a.waitForSelector('.champion-banner');
  });

  await step('home-brew team types: design a mixed team, send back, edit, approve, draft', async () => {
    await b.goto(B + '/teams');
    await b.click('a:has-text("Design a team type")');
    await b.waitForURL(/\/rosters\/new$/);
    await b.fill('.panel .field:has-text("Name") input >> nth=0', 'Border Raiders');
    await b.locator('select[aria-label="Official team"]').selectOption({ label: 'Orc' });
    await b.click('button:has-text("Start from the whole Orc team")');
    await b.click('button[aria-label="Remove Troll"]');
    await b.locator('select[aria-label="Official team"]').selectOption({ label: 'Human' });
    await pick(b.locator('.card:has(select[aria-label="Official position"])'), /^Human Blitzer/);
    await b.click('button:has-text("Add it")');
    await b.waitForSelector('.position-editor .badge:has-text("from Human")');
    await b.waitForSelector('.alert.ok:has-text("Ready to send")');
    await snap(b, 'roster-designer');
    await b.click('button:has-text("Send for approval")');
    await b.waitForURL(/\/teams$/);
    await b.waitForSelector('.custom-roster-list li:has-text("Border Raiders") .badge:has-text("Waiting")');
    // the commissioner sends it back with a note
    await a.goto(B + '/teams');
    const row = a.locator('.custom-roster-list li', { hasText: 'Border Raiders' });
    await row.locator('input[aria-label="Note for Border Raiders"]').fill('Name it after the border');
    await row.locator('button:has-text("Send back")').click();
    await a.waitForSelector('.custom-roster-list li:has-text("Border Raiders") .badge:has-text("Sent back")');
    // the coach edits it and sends it again
    await b.goto(B + '/teams');
    await b.waitForSelector('.custom-roster-list li:has-text("Name it after the border")');
    await b.locator('.custom-roster-list li', { hasText: 'Border Raiders' }).locator('a:has-text("Edit")').click();
    await b.waitForURL(/\/rosters\/\d+$/);
    await b.fill('.panel .field:has-text("Name") input >> nth=0', 'Badlands Border Raiders');
    await b.click('button:has-text("Send the changes for approval")');
    await b.waitForURL(/\/teams$/);
    await a.goto(B + '/teams');
    await a.locator('.custom-roster-list li', { hasText: 'Badlands Border Raiders' }).locator('button:has-text("Approve")').click();
    await a.waitForSelector('.custom-roster-list li:has-text("Badlands Border Raiders") .badge:has-text("Approved")');
    await snap(a, 'roster-approvals');
    // now any coach can draft it
    await draft(b, { ruleset: 'Sevens + BB2025 progression', roster: 'Badlands Border Raiders', name: 'Raiders of the Border', hires: [['Orc Lineman', 5], ['Human Blitzer', 2]] });
    await b.waitForSelector('text=Team value');
    await b.goto(B + '/teams');
    if (await b.locator('.custom-roster-list li:has-text("Badlands Border Raiders") button:has-text("Delete")').count()) errors.push('A team type in use can still be deleted');
  });

  await step('tier lists: competitions by tier and Team Value, moving a team type', async () => {
    // a competition for tier 1 only, with its own cap for tier 1
    await a.goto(B + '/competitions');
    await a.click('button:has-text("New competition")');
    await a.fill('.modal input >> nth=0', 'Top Tier Invitational');
    await a.click('.modal .template .title:text-is("League")');
    await pick(a.locator('.modal'), /^Sevens \+ BB2025 progression/);
    await a.click('.modal summary:has-text("Tiers and Team Value by tier")');
    for (const t of ['Tier 2', 'Tier 3', 'Tier 4', 'No tier']) await a.locator(`.modal input[aria-label="${t} may enter"]`).uncheck();
    await a.locator('.modal input[aria-label="Max TV for Tier 1"]').fill('900');
    await a.locator('.modal .field', { hasText: 'Min TV in k' }).locator('input').fill('100');
    await snap(a, 'comp-tiers');
    await a.click('.modal button:has-text("Create competition")');
    await a.waitForURL(/\/competitions\/\d+$/);
    const id = Number(a.url().split('/').pop());
    await a.waitForSelector('.page-head .badge:has-text("Sevens: Tier 1")');
    // Sam's Orcs are tier 2, so they cannot enter, and Sam is told why
    await b.goto(`${B}/competitions/${id}`);
    await b.waitForSelector('.entry-refused li:has-text("Gouged Eye 7s")');
    if (!(await b.locator('.entry-refused', { hasText: 'Orc is Tier 2' }).count())) errors.push('The join panel does not say why a tier 2 team cannot enter');
    // the commissioner moves Orc to tier 1 and renames it
    await a.goto(B + '/tiers');
    await a.locator('select[aria-label="Tier for Orc"]').selectOption({ label: 'Tier 1' });
    await a.locator('input[aria-label="Name of tier 1"]').fill('Elite');
    await a.click('button:has-text("+ Add a tier")');
    await a.click('button:has-text("Remove Tier 5")');
    await a.click('button:has-text("Save tier lists")');
    await okAlert(a, /Tier lists saved/);
    await snap(a, 'tier-lists');
    await a.click('.tabs button:has-text("Elevens")');
    await a.waitForSelector('.tier-col input[aria-label="Name of tier 1"]');
    await b.goto(`${B}/competitions/${id}`);
    await pick(b.locator('.join-panel'), /Gouged Eye/);
    // back to the official list for the rest of the run
    await a.click('.tabs button:has-text("Sevens")');
    await a.click('button:has-text("Back to the official Sevens list")');
    await a.click('button:has-text("Save tier lists")');
    await okAlert(a, /Tier lists saved/);
    await a.goto(`${B}/competitions/${id}`);
    await a.click('button:has-text("Delete")');
    await a.waitForURL(/\/competitions$/);
    gone.add(`/competitions/${id}`);
  });

  await step('knockout: the final crowns the champion by itself', async () => {
    await a.goto(`${B}/competitions/${compOff}`);
    await a.waitForSelector('.bracket');
    if (!(await a.locator('.champion-banner').count())) errors.push('No champion shown after the knockout final');
    await snap(a, 'knockout-champion');
  });

  await step('printable team sheet', async () => {
    await a.goto(`${B}/teams/${gHuman}`);
    await a.waitForSelector('text=Team value');
    if (await a.locator('.team-sheet').isVisible()) errors.push('The printable team sheet shows on screen');
    await a.emulateMedia({ media: 'print' });
    const rows = await a.locator('.team-sheet .ts-players tbody tr:not(.ts-blank)').count();
    if (!(await a.locator('.team-sheet').isVisible()) || rows < 7) errors.push(`Team sheet when printing: visible ${await a.locator('.team-sheet').isVisible()}, ${rows} players`);
    if (await a.locator('.topbar').isVisible() || await a.locator('.stat-tiles').isVisible()) errors.push('The page around the team sheet is printed too');
    await a.screenshot({ path: `${S}${String(++shot).padStart(2, '0')}-team-sheet-print.png`, fullPage: true });
    await a.pdf({ path: `${S}team-sheet.pdf`, landscape: true }).catch(() => {});
    await a.emulateMedia({ media: 'screen' });
  });

  await step('team page: staff, adjust, chosen skill, characteristic, release, return, image', async () => {
    await a.goto(`${B}/teams/${gHuman}`);
    await a.waitForSelector('text=Team value');
    await a.click('button:has-text("Adjust")');
    await a.fill('.modal input.num >> nth=0', '500');
    await a.click('.modal button:has-text("Apply team changes")');
    await a.waitForTimeout(300);
    await a.locator('.modal select').selectOption({ index: 1 });
    await a.fill('.modal .field:has-text("SPP") input', '60');
    await a.click('.modal button:has-text("Apply SPP")');
    await a.waitForTimeout(300);
    await a.click('.modal button[aria-label="Close"]');
    for (let i = 0; i < 20; i++) {
      const buy = a.locator('.stat-tiles button:not([disabled])').first();
      if (!(await buy.count())) break;
      await buy.click();
      await a.waitForTimeout(300);
    }
    if (await a.locator('.stat-tiles button:not([disabled])').count()) errors.push('Staff still buyable after 20 purchases');
    // player #1: chosen primary skill, then a characteristic roll
    const row1 = a.locator('table.roster tbody tr').first();
    await row1.locator('button.level-up').click();
    // a random skill rolled earlier may still be waiting to be picked
    await a.waitForSelector('.modal');
    await a.waitForTimeout(300);
    if (await a.locator('.modal button', { hasText: /^Take [A-Z]/ }).count()) {
      await keepRolledSkill(a);
      await row1.locator('button.level-up').click();
    }
    const chosen = a.locator('.modal .advance-option', { hasText: 'Chosen Primary skill' });
    await pickSkill(chosen.locator('.skill-picker'), 'level-up-skill-text');
    await chosen.locator('button:has-text("Take")').click();
    await a.waitForSelector('.modal', { state: 'detached' });
    await row1.locator('button.level-up').click();
    await a.click('.modal button:has-text("Roll D8")');
    await a.waitForSelector('.modal .alert.warn:has-text("Characteristic roll")');
    await snap(a, 'characteristic-roll', false);
    const plus = a.locator('.modal button:has-text("+1")');
    if (await plus.count()) await plus.first().click();
    else { await pickSkill(a.locator('.modal .skill-picker').first()); await a.click('.modal button:has-text("Take primary")'); }
    await a.waitForSelector('.modal', { state: 'detached' });
    // undo that advancement from the commissioner panel
    await a.click('button:has-text("Adjust")');
    await a.locator('.modal select').selectOption({ index: 1 });
    await a.click('.modal button:has-text("Undo last advancement")');
    await a.waitForTimeout(300);
    await a.click('.modal button[aria-label="Close"]');
    // a random Primary skill: two are rolled and the coach keeps one (or the same one twice is gained)
    await row1.locator('button.level-up').click();
    await a.locator('.modal button.primary', { hasText: /^\s*Roll (?!D8)/ }).first().click(); // the first Primary category
    await keepRolledSkill(a, 'random-skill-pick');
    // release the last player, show them, bring them back
    const lastRow = a.locator('table.roster tbody tr').last();
    const name = (await lastRow.locator('button.pname').innerText()).trim();
    await lastRow.locator('button:text-is("Edit")').click();
    await a.click('.modal button:has-text("Release player")');
    await a.waitForSelector('.modal', { state: 'detached' });
    await a.locator('label.check:has-text("Show dead & released") input').check();
    await a.waitForSelector('text=Released');
    await a.click('button:has-text("Adjust")');
    const opt = a.locator('.modal select option', { hasText: '(retired)' }).first();
    await a.locator('.modal select').selectOption(await opt.getAttribute('value'));
    await a.click('.modal button:has-text("Return to roster")');
    await a.waitForTimeout(300);
    for (const btn of await a.locator('.modal button:has-text("Clear Miss Next Game"), .modal button:has-text("Remove injury")').all()) await btn.click();
    await a.click('.modal button[aria-label="Close"]');
    await a.locator('label.check:has-text("Show dead & released") input').uncheck();
    if (!(await a.locator('table.roster tbody tr', { hasText: name }).count())) errors.push(`${name} not back on the roster`);
    // image: remove it again
    await a.click('button:has-text("Name & colours")');
    await a.click('.modal button:has-text("Remove image")');
    await a.waitForSelector('.modal label:has-text("Upload image")');
    await a.click('.modal button[aria-label="Close"]');
    await snap(a, 'team-after-extras');
  });

  await step('Sevens: granted advancement, secondary route, pro offers', async () => {
    await a.goto(`${B}/teams/${gDwarf}`);
    await a.waitForSelector('text=Team value');
    await a.click('button:has-text("Adjust")');
    await a.click('.modal button:has-text("Grant a Sevens advancement")');
    await a.waitForTimeout(300);
    await a.click('.modal button[aria-label="Close"]');
    await a.click('button:has-text("Secondary route")');
    await a.click('button:has-text("Select random player")');
    await a.locator('.level-panel select').selectOption({ index: 1 });
    await a.click('button:has-text("Roll twice")');
    await a.waitForSelector('.level-panel :text("keep one")');
    await snap(a, 'sevens-secondary', false);
    await a.locator('.level-panel .btn-row button.primary').first().click();
    await a.waitForTimeout(500);
    for (let i = 0; i < 3; i++) {
      const keep = a.locator('.alert.warn button:has-text("Keep"):not([disabled])').first();
      const letGo = a.locator('.alert.warn button:has-text("Let go")').first();
      if (await keep.count()) await keep.click(); else if (await letGo.count()) await letGo.click(); else break;
      await a.waitForTimeout(300);
    }
  });

  await step('re-draft and retire', async () => {
    await b.goto(`${B}/teams/${sClassic}`);
    await b.waitForSelector('text=Team value');
    await b.click('button:has-text("Re-draft for a new season")');
    const go = b.locator('.modal button:text-is("Re-draft")');
    for (const box of await b.locator('.modal input[type=checkbox][aria-label^="Keep"]').all()) {
      if (await go.isEnabled()) break;
      await box.uncheck();
    }
    await b.locator('.modal input[type=checkbox][aria-label^="Keep"]').last().uncheck();
    await go.click();
    await b.waitForSelector('.modal', { state: 'detached' });
    await b.click('.tabs button:has-text("History")');
    if (!(await b.locator('text=/re-draft/i').count())) errors.push('Re-draft not in the team history');
    await b.click('.tabs button:has-text("Roster")');
    await b.click('button:has-text("Retire team")');
    await b.waitForSelector('.badge:has-text("Retired")');
    await snap(b, 'team-retired');
  });

  await step('play-by dates and the history page', async () => {
    await a.goto(`${B}/competitions/${compSpp}`);
    await a.click('.tabs button:has-text("Fixtures")');
    await a.locator('input[aria-label="Play-by date"]').first().fill('2020-01-01');
    await a.locator('input[aria-label="Play-by date"]').first().press('Enter');
    await a.waitForSelector('.badge.red:has-text("Overdue")', { timeout: 5000 }).catch(() => {});
    if (!(await a.locator('.badge.red:has-text("Overdue")').count()) && !(await a.locator('text=/play by/i').count())) errors.push('Play-by date not shown');
    await a.locator('input[aria-label="Play-by date"]').first().fill('');
    await a.locator('input[aria-label="Play-by date"]').first().blur();
    await a.waitForTimeout(400);
    await a.goto(`${B}/history`);
    await a.waitForSelector('text=Hall of Fame');
    if (!(await a.locator('.champ-card').count())) errors.push('No champion on the history page');
    await snap(a, 'history');
  });

  await step('email settings and forgotten PIN', async () => {
    await b.goto(`${B}/admin`);
    await b.fill('input[aria-label="Email address"]', 'sam@example.com');
    await b.click('button:has-text("Save address")');
    await b.waitForTimeout(400);
    await snap(b, 'account-email');
    const guest = await mk();
    await guest.goto(B);
    await guest.selectOption('form select', 'Sam');
    const link = guest.locator('button.linklike:has-text("Forgot your PIN?")');
    // without a mail server the page says to ask the commissioner instead
    if (await link.count()) { await link.click(); await guest.waitForTimeout(400); }
    else if (!(await guest.locator('text=Ask the commissioner').count())) errors.push('No help for a forgotten PIN');
    await snap(guest, 'forgot-pin', false);
    await refusal(guest, async () => {
      await guest.goto(`${B}/reset-pin?token=nonsense`);
      await guest.locator('input[type=password]').first().fill('4321');
      await guest.locator('input[type=password]').nth(1).fill('4321');
      await guest.click('button:has-text("Save PIN")');
    }, /expired|invalid/i);
    await guest.context().close();
  });

  await step('discord: connect the channel, test, events, coach ID, disconnect', async () => {
    await a.goto(`${B}/admin`);
    await a.waitForSelector('h2:has-text("Discord channel")');
    await refusal(a, async () => {
      await a.fill('input[aria-label="Discord webhook URL"]', 'https://example.com/not-a-webhook');
      await a.click('button:has-text("Connect")');
    }, /isn't a Discord webhook/);
    await a.fill('input[aria-label="Discord webhook URL"]', 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_ABCDEFG-123');
    await a.click('button:has-text("Connect")');
    await a.waitForSelector('code.webhook');
    await a.click('button:has-text("Send a test message")');
    await a.waitForSelector('.alert.ok:has-text("Test message sent")');
    await a.click('input[aria-label="Post Play-by reminders"]');
    await a.waitForSelector('.alert.ok:has-text("play-by reminders: off")');
    await a.click('input[aria-label="Post Play-by reminders"]');
    // the coach's own Discord ID, for @mentions
    await a.reload();
    await a.waitForSelector('input[aria-label="Discord user ID"]');
    await a.click('summary:has-text("How do I find my Discord user ID?")');
    await refusal(a, async () => {
      await a.fill('input[aria-label="Discord user ID"]', 'Gabe#1234');
      await a.click('section:has(input[aria-label="Discord user ID"]) button:has-text("Save")');
    }, /17 to 20 digits/);
    await a.fill('input[aria-label="Discord user ID"]', '123456789012345678');
    await a.click('section:has(input[aria-label="Discord user ID"]) button:has-text("Save")');
    await a.waitForSelector('.alert.ok:has-text("Discord ID saved")');
    await snap(a, 'admin-discord');
    await a.click('button:has-text("Disconnect")');
    await a.waitForSelector('.alert.ok:has-text("disconnected")');
  });

  await step('competition activity log, and viewing another coach\'s team', async () => {
    // Sam reads the activity of the league, which includes Gabe's team
    await b.goto(`${B}/competitions/${compSpp}`);
    await b.click('.tabs button:has-text("Activity")');
    await b.waitForSelector('.activity-list li');
    await b.locator('select[aria-label="Kind of change"]').selectOption({ label: 'Results' });
    await b.waitForSelector('.activity-list li .badge:has-text("Result")');
    await b.locator('select[aria-label="Kind of change"]').selectOption({ label: 'Everything' });
    await pick(b.locator('.activity-filters'), /Reikland Reavers 7s/);
    await b.waitForSelector('.activity-list li');
    if (await b.locator('.activity-list li', { hasNotText: 'Reikland Reavers 7s' }).count()) errors.push('Activity team filter shows other teams');
    await snap(b, 'comp-activity');
    // and opens that team from the log: read only
    await b.locator('.activity-list li a').first().click();
    await b.waitForURL(new RegExp(`/teams/${gHuman}$`));
    await b.waitForSelector('.alert.view-only:has-text("viewing Gabe\'s team")');
    for (const label of ['Hire player', 'Friendly', 'Name & colours', 'Level up', 'Edit', 'Retire team']) {
      if (await b.locator(`button:has-text("${label}")`).count()) errors.push(`Another coach's team shows the "${label}" button`);
    }
    if (await b.locator('.stat-tiles button').count()) errors.push('Another coach\'s team shows buy buttons');
    await b.locator('table.roster .pname').first().click(); // the player card still opens
    await b.waitForSelector('.modal .stat-table');
    await b.keyboard.press('Escape');
    await b.click('.tabs button:has-text("Notes")');
    if (await b.locator('textarea').count()) errors.push('Another coach\'s notes are editable');
    await snap(b, 'team-view-only');
    // the commissioner can edit anyone's team, and is told whose it is
    await a.goto(`${B}/teams/${sOrc}`);
    await a.waitForSelector('.alert.view-only:has-text("Commissioner")');
    if (!(await a.locator('button:has-text("Hire player")').count())) errors.push('The commissioner cannot edit another coach\'s team');
    // the teams list filters by coach
    await b.goto(`${B}/teams`);
    await b.locator('select[aria-label="Filter by coach"]').selectOption({ label: 'Gabe' });
    if (await b.locator('.team-card', { hasText: 'Gouged Eye' }).count()) errors.push('Coach filter on the teams page shows other coaches');
  });

  // ---------------------------------------------------------- remaining screens
  for (const [path, name] of [['/', 'dashboard'], ['/teams', 'teams'], ['/rules', 'rules'], ['/rules/teams', 'rules-teams'], ['/rules/skills', 'rules-skills'],
    ['/rules/advancement', 'rules-adv'], ['/rules/faq', 'rules-faq'], ['/rules/sources', 'rules-sources'], ['/admin', 'admin'], ['/art', 'art']]) {
    await a.goto(B + path);
    await a.waitForTimeout(400);
    await snap(a, name);
  }
  await b.goto(`${B}/admin`);
  await snap(b, 'account');

  // ---------------------------------------------------------- phone pass over every visited screen
  const phone = await mk({ ...devices['iPhone 13'] });
  await login(phone, 'Gabe', '1234');
  const extra = [`/teams/${sClassic}`, `/teams/${sOrc}`, `/teams/${sSkaven}`, '/teams/new'];
  for (const path of [...visited, ...extra]) {
    if (path === '/art' || gone.has(path)) continue;
    await phone.goto(B + path);
    await phone.waitForTimeout(500);
    await overflow(phone, `phone ${path}`);
    await phone.screenshot({ path: `${S}m-${path.replace(/\W+/g, '_') || 'root'}.png`, fullPage: true });
  }
  // phone: open the team page modals too
  await phone.goto(`${B}/teams/${gHuman}`);
  await phone.click('button:has-text("Hire player")');
  await overflow(phone, 'phone hire modal');
  await phone.screenshot({ path: `${S}m-hire.png` });

  if (!refusals.length) errors.push('No refusals were provoked; the refusal checks did not run');
  console.log(JSON.stringify({ errors, overflow: overflowReport, refusalsSeen: refusals.length, visited: [...visited] }, null, 1));
  await browser.close();
  if (errors.length || overflowReport.length) process.exitCode = 1;
})().catch(async (e) => {
  for (const ctx of browser?.contexts() ?? []) for (const pg of ctx.pages()) await pg.screenshot({ path: `${S}FAIL-${Math.random().toString(36).slice(2, 6)}.png`, fullPage: true }).catch(() => {});
  console.log('FAILED', e.message, JSON.stringify({ errors, overflow: overflowReport }, null, 1));
  await browser?.close();
  process.exit(1);
});
