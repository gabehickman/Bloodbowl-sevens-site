// Usage: BASE=http://localhost:3001 COACH=Morgan PIN=1234 node scripts/site-ux.cjs
// (against the demo league: npm run demo). Needs the playwright package and Chromium.
// Site-wide UI/UX review: follows every link from the home page (two pages of each kind, such as
// two team pages), and reviews each page on a laptop, a big screen and a phone with the same checks
// as the pitch suite (sideways scrolling, tap sizes, text size, contrast), plus lines of text too
// long to read comfortably and how much of the page is set in capitals. Saves a screenshot of each.
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');
const { review } = require('./ux-review.cjs');

const B = process.env.BASE ?? 'http://localhost:3001';
const S = process.env.SHOTS ?? path.resolve('site-shots') + '/';
const COACH = process.env.COACH ?? 'Morgan';
const PIN = process.env.PIN ?? '1234';
fs.mkdirSync(S, { recursive: true });

const ux = [];
const errors = [];
const stats = [];

const SIZES = [
  ['laptop', { viewport: { width: 1366, height: 768 } }, false],
  ['desktop', { viewport: { width: 1920, height: 1080 } }, false],
  ['phone', { ...devices['Pixel 7'] }, true],
];

async function login(page) {
  await page.goto(B);
  await page.selectOption('form select', COACH);
  await page.fill('input[type=password]', PIN);
  await page.click('button:has-text("Enter the stadium")');
  await page.waitForSelector('nav');
}
const kind = (u) => u.replace(/\/\d+/g, '/:id');
const slug = (u) => (u === '/' ? 'home' : u.replace(/^\//, '').replace(/\W+/g, '_'));

/** Long lines and capitals: things the frontend-design guidance asks about that a rule can measure. */
async function typography(page) {
  return page.evaluate(() => {
    const long = [];
    for (const el of document.querySelectorAll('p, li, td, .muted, label')) {
      const text = (el.innerText || '').trim();
      if (text.length < 120 || el.closest('nav, .pitch')) continue;
      const cs = getComputedStyle(el);
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4;
      const lines = Math.max(1, Math.round(el.getBoundingClientRect().height / lh));
      if (lines < 2) { if (text.length > 110) long.push(`one line of ${text.length} characters: "${text.slice(0, 40)}…"`); continue; }
      const perLine = text.length / lines;
      if (perLine > 95) long.push(`${Math.round(perLine)} characters a line: "${text.slice(0, 40)}…"`);
    }
    let caps = 0; let words = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.textContent.trim();
      if (!t || !n.parentElement || n.parentElement.closest('svg, script, style, option')) continue;
      const w = t.split(/\s+/).length;
      words += w;
      if (getComputedStyle(n.parentElement).textTransform === 'uppercase') caps += w;
    }
    return { long: [...new Set(long)].slice(0, 8), caps: words ? Math.round((100 * caps) / words) : 0 };
  });
}

(async () => {
  const browser = await chromium.launch();

  // signed out
  for (const [name, opts, touch] of SIZES) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    for (const u of ['/login', '/reset-pin']) {
      await page.goto(B + u);
      await page.waitForTimeout(400);
      await review(page, `${name} ${u}`, { touch }, ux);
      await page.screenshot({ path: `${S}${slug(u)}-${name}.png` });
    }
    await ctx.close();
  }

  // crawl from the home page, two pages of each kind
  const ctx = await browser.newContext(SIZES[0][1]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror on ${page.url()}: ${e.message}`));
  await login(page);
  const seen = new Map();
  const queue = ['/'];
  const pages = [];
  while (queue.length && pages.length < 60) {
    const u = queue.shift();
    const k = kind(u);
    if ((seen.get(k) ?? 0) >= 2 || pages.includes(u)) continue;
    seen.set(k, (seen.get(k) ?? 0) + 1);
    pages.push(u);
    await page.goto(B + u);
    await page.waitForLoadState('networkidle').catch(() => {});
    const links = await page.$$eval('a[href^="/"]', (as) => as.map((a) => a.getAttribute('href').split('#')[0].split('?')[0]));
    for (const l of links) if (l && !/\/api\/|\/logout|\.\w+$/.test(l) && !pages.includes(l) && !queue.includes(l)) queue.push(l);
  }
  await ctx.close();

  for (const [name, opts, touch] of SIZES) {
    const c = await browser.newContext(opts);
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`${name} pageerror on ${p.url()}: ${e.message}`));
    await login(p);
    for (const u of pages) {
      await p.goto(B + u);
      await p.waitForLoadState('networkidle').catch(() => {});
      await p.waitForTimeout(300);
      await review(p, `${name} ${u}`, { touch }, ux);
      if (name === 'laptop') {
        const t = await typography(p);
        stats.push({ page: u, caps: t.caps, long: t.long });
        await p.screenshot({ path: `${S}${slug(u)}-laptop-full.png`, fullPage: true });
      }
      await p.screenshot({ path: `${S}${slug(u)}-${name}.png` });
    }
    await c.close();
  }

  console.log(JSON.stringify({ pages, errors, ux, stats }, null, 1));
  await browser.close();
})().catch((e) => { console.log('FAILED', e.stack, JSON.stringify({ errors, ux, stats }, null, 1)); process.exit(1); });
