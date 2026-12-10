// Usage: start a fresh server (e.g. DB_PATH=/tmp/e2e.db PORT=3123 npm start after npm run build),
// then: BASE=http://localhost:3123 node scripts/e2e.cjs   (needs the playwright package and Chromium)
// Full click-through of every screen, with overflow detection at desktop and phone widths.
const { chromium, devices } = require('playwright');
const S = process.env.SHOTS ?? require('path').resolve('e2e-shots') + '/';
const B = process.env.BASE ?? 'http://localhost:3123';
require('fs').mkdirSync(S, { recursive: true });

const errors = [];
const overflowReport = [];
const visited = new Set();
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
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));
  page.on('response', async (r) => { if (r.status() >= 400 && r.url().includes('/api/')) errors.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()} ${(await r.text().catch(() => '')).slice(0, 160)}`); });
  return page;
}

const pick = async (scope, re) => {
  const pg = typeof scope.page === 'function' ? scope.page() : scope;
  const sel = scope.locator('select').filter({ has: pg.locator('option', { hasText: re }) }).first();
  const val = await sel.locator('option', { hasText: re }).first().getAttribute('value');
  await sel.selectOption(val);
};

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
  await pick(page.locator('.modal'), new RegExp(format));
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
  // fan factors
  await page.locator('button:has-text("Roll")').first().click();
  // home side: first player scores, second causes a casualty
  const home = page.locator('section.panel').nth(1);
  const row = (n) => home.locator('tbody tr').nth(n);
  await row(0).locator('input.num').nth(0).fill(String(tds));
  await row(1).locator('input.num').nth(1).fill('1');
  await home.locator('button:has-text("Random MVP")').click();
  const away = page.locator('section.panel').nth(2);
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
    hires: [['Dwarf Blitzer', 1], ['Dwarf Runner', 1], ['Dwarf Blocker Lineman', 5]] });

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
    await a.click('.modal button:has-text("Roll random skill")');
    await a.waitForTimeout(500);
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
  await a.click('button:has-text("Fill in roster order")');
  await a.waitForTimeout(300);
  await a.locator('.piece.mine').first().click();
  await a.waitForSelector('.piece-panel');
  await snap(a, 'board-selected', false);
  await a.locator('.sq[aria-label="Square 9, 6"]').click({ force: true });
  await a.waitForTimeout(400);
  await a.locator('.piece.mine').first().hover();
  await snap(a, 'board-hover', false);
  await a.click('.dice-buttons button:has-text("2 Block")');
  await a.click('.dice-buttons button:has-text("D6") >> nth=0');
  await a.waitForTimeout(300);
  const b2 = await mk();
  await login(b2, 'Sam', '5678');
  await b2.goto(boardUrl);
  await b2.waitForSelector('.pitch .piece');
  await b2.click('button:has-text("Fill in roster order")');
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
  await a.locator('.sq[aria-label="Square 8, 2"]').click({ force: true });
  await a.click('button[aria-label="Home touchdown"]');
  await a.click('button[aria-label="Use a home re-roll"]');
  await a.waitForTimeout(1800);
  await snap(a, 'board-home');
  await b2.waitForTimeout(1800);
  await snap(b2, 'board-away');
  const score = await b2.locator('.bh-score span').innerText();
  if (!score.replace(/\s/g, '').startsWith('1')) errors.push(`Away coach does not see the home TD (score "${score}")`);
  if (!(await b2.locator('.log-list li', { hasText: 'Your Blitzer is going down' }).count())) errors.push('Chat message missing');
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
    for (let i = 1; i <= 3; i++) await a.locator('.level-panel select').nth(i).selectOption({ index: 1 });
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
    if (path === '/art') continue;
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

  console.log(JSON.stringify({ errors, overflow: overflowReport, visited: [...visited] }, null, 1));
  await browser.close();
  if (errors.length || overflowReport.length) process.exitCode = 1;
})().catch(async (e) => {
  for (const ctx of browser?.contexts() ?? []) for (const pg of ctx.pages()) await pg.screenshot({ path: `${S}FAIL-${Math.random().toString(36).slice(2, 6)}.png`, fullPage: true }).catch(() => {});
  console.log('FAILED', e.message, JSON.stringify({ errors, overflow: overflowReport }, null, 1));
  await browser?.close();
  process.exit(1);
});
