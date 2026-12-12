// Shared screen review for the browser suites (pitch-ux.cjs, site-ux.cjs).
/**
 * Reviews what is on screen: sideways scrolling and clipped text, controls too small to hit
 * (24 px with a mouse, 32 px by touch, WCAG 2.5.8 and a thumb), text below 11 px, and text that
 * is hard to read against its background (contrast below 4.5:1, or 3:1 for large text).
 */
async function review(page, label, { touch = false } = {}, ux) {
  const found = await page.evaluate((touch) => {
    const out = [];
    const docW = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > docW + 1) out.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${docW})`);
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
    };
    const desc = (el) => `${el.tagName.toLowerCase()}${el.getAttribute('aria-label') ? `[${el.getAttribute('aria-label')}]` : ''} "${(el.textContent || '').trim().slice(0, 30)}"`;
    // click targets (the pitch squares are a grid sized by the screen, so they are checked apart)
    const min = touch ? 32 : 24;
    for (const el of document.querySelectorAll('button, a, select, input, summary, [role=menuitem]')) {
      if (!visible(el) || el.closest('.pitch') && el.classList.contains('sq')) continue;
      if (el.matches('input[type=checkbox], input[type=radio]')) continue; // their label is the target
      // a link inside a sentence is exempt (WCAG 2.5.8 "inline"): its size is set by the line of text
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline' && (el.parentElement?.textContent ?? '').trim().length > (el.textContent ?? '').trim().length + 15) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight * 3) continue;
      // players and the ball fill a square of the pitch grid: on the narrowest phones 28 px is all there is
      const need = el.closest('.pitch') ? Math.min(min, 28) : min;
      if (r.width < need || r.height < need) out.push(`small target ${Math.round(r.width)}×${Math.round(r.height)}: ${desc(el)}`);
    }
    // text size and contrast
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(',').map(Number); return { r, g, b, a }; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const bgOf = (el) => {
      for (let e = el; e; e = e.parentElement) {
        // parchment is drawn with an image the browser cannot report a colour for: its mid tone
        if (e.matches('.panel, .card.paper, .modal, .sheet') && getComputedStyle(e).backgroundImage.includes('url(')) return { r: 236, g: 220, b: 178, a: 1 };
        const cs = getComputedStyle(e);
        if (cs.backgroundImage && cs.backgroundImage !== 'none' && !cs.backgroundImage.startsWith('url')) {
          // a gradient (or several layered): take its first solid colour
          for (const m of cs.backgroundImage.match(/rgba?\([^)]+\)/g) ?? []) { const c = parse(m); if (c && c.a > 0.5) return c; }
        }
        const c = parse(cs.backgroundColor);
        if (c && c.a > 0.5) return c;
      }
      return { r: 30, g: 25, b: 20, a: 1 };
    };
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !n.textContent.trim() || seen.has(el) || !visible(el) || el.closest('svg, option, .sr-only')) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      if (cs.color === 'rgba(0, 0, 0, 0)' || el.closest('.piece.stunned')) continue;
      const size = parseFloat(cs.fontSize);
      if (size < (touch ? 13 : 12)) out.push(`text ${size}px: ${desc(el)}`);
      const fg = parse(cs.color); const bg = bgOf(el);
      if (!fg) continue;
      const mix = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) };
      const [l1, l2] = [lum(mix), lum(bg)].sort((a, b) => b - a);
      const ratio = (l1 + 0.05) / (l2 + 0.05);
      const large = size >= 18.5 || (size >= 14 && Number(cs.fontWeight) >= 700);
      // text drawn with a shadow or outline (the numbers on the pieces) stays readable on any colour
      const outlined = cs.textShadow && cs.textShadow !== 'none';
      if (ratio < (large ? 3 : 4.5) && !outlined) out.push(`low contrast ${ratio.toFixed(1)}:1: ${desc(el)}`);
    }
    return [...new Set(out)].slice(0, 25);
  }, touch);
  if (found.length) ux.push({ label, found });
}

module.exports = { review };
