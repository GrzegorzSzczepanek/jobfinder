import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./page.html', import.meta.url), 'utf8');
const style = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/i)[1];

function cssTokens(css) {
  const map = new Map();
  for (const block of css.matchAll(/:root\s*\{([\s\S]*?)\}/g)) {
    const re = /--([\w-]+)\s*:\s*([^;]+);/g;
    let match;
    while ((match = re.exec(block[1])) !== null) {
      map.set(`--${match[1]}`, match[2].trim());
    }
  }
  return map;
}

const tokens = cssTokens(style);

function parseRules(css) {
  const rules = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open === -1) break;
    const selector = css.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth += 1;
      else if (css[j] === '}') depth -= 1;
      j += 1;
    }
    const body = css.slice(open + 1, j - 1);
    if (/^@media\b/.test(selector)) {
      for (const inner of parseRules(body)) rules.push({ ...inner, media: selector });
    } else if (!selector.startsWith('@')) {
      rules.push({ selector, body, media: null });
    }
    i = j;
  }
  return rules;
}

const rules = parseRules(style);

function decl(body, prop) {
  const re = new RegExp(`(?:^|[;{])\\s*${prop}\\s*:\\s*([^;]+)`, 'i');
  const match = re.exec(body);
  return match ? match[1].trim() : null;
}

function selectors(selector) {
  return selector.split(',').map((part) => part.trim());
}

function resolveVars(value) {
  return value.replace(/var\(\s*(--[\w-]+)\s*\)/g, (_, name) => tokens.get(name) ?? '');
}

function pxValues(value) {
  const resolved = resolveVars(value || '');
  return [...resolved.matchAll(/(\d+(?:\.\d+)?)px/g)].map((match) => Number(match[1]));
}

function mediaMax(media) {
  const match = /max-width\s*:\s*(\d+(?:\.\d+)?)px/.exec(media || '');
  return match ? Number(match[1]) : null;
}

test('header is an asymmetric grid with two tracks and collapses below 760px', () => {
  const header = rules.find(
    (rule) => rule.media === null && selectors(rule.selector).includes('header') && decl(rule.body, 'display') === 'grid',
  );
  assert.ok(header, 'header must declare display: grid');

  const columns = decl(header.body, 'grid-template-columns');
  assert.ok(columns, 'header is missing grid-template-columns');
  const tracks = [...columns.matchAll(/([\d.]+)fr/g)].map((match) => Number(match[1]));
  assert.equal(tracks.length, 2, `header must have two tracks, got ${tracks.length}`);
  assert.notEqual(tracks[0], tracks[1], 'header tracks must differ');
  const ratio = Math.max(...tracks) / Math.min(...tracks);
  assert.ok(ratio >= 1.4, `header column ratio ${ratio.toFixed(2)} is below 1.4`);

  const collapse = rules.find(
    (rule) =>
      rule.media &&
      mediaMax(rule.media) !== null &&
      mediaMax(rule.media) <= 760 &&
      selectors(rule.selector).includes('header') &&
      decl(rule.body, 'grid-template-columns') !== null,
  );
  assert.ok(collapse, 'missing a <=760px rule collapsing the header');

  const collapsed = [...decl(collapse.body, 'grid-template-columns').matchAll(/([\d.]+)fr/g)];
  assert.equal(collapsed.length, 1, 'header must collapse to a single column');
  assert.equal(Number(collapsed[0][1]), 1, 'collapsed header must be 1fr');
});

test('layout containers share a bounded max-width and nothing exceeds 900px', () => {
  for (const name of ['header', 'main', 'footer']) {
    const rule = rules.find(
      (r) =>
        r.media === null &&
        selectors(r.selector).includes(name) &&
        decl(r.body, 'max-width') !== null,
    );
    assert.ok(rule, `missing max-width for ${name}`);
    const values = pxValues(decl(rule.body, 'max-width'));
    assert.equal(values.length, 1, `${name} max-width must be a single px value`);
    assert.ok(values[0] >= 680 && values[0] <= 820, `${name} max-width ${values[0]}px outside 680-820`);
  }

  for (const rule of rules) {
    const raw = decl(rule.body, 'max-width');
    if (raw === null) continue;
    for (const value of pxValues(raw)) {
      assert.ok(value <= 900, `max-width ${value}px exceeds 900 in "${rule.selector}"`);
    }
  }
});

test('.panel drops the card frame and keeps 48px vertical rhythm', () => {
  const panel = rules.find((rule) => rule.media === null && rule.selector === '.panel');
  assert.ok(panel, 'missing .panel rule');
  assert.ok(!/\bborder\s*:/i.test(panel.body), '.panel must not set a border');
  assert.ok(!/\bborder-radius\s*:/i.test(panel.body), '.panel must not set a border-radius');
  assert.ok(!/\bbox-shadow\s*:/i.test(panel.body), '.panel must not set a box-shadow');

  const top = pxValues(decl(panel.body, 'margin-top'))[0];
  const bottom = pxValues(decl(panel.body, 'margin-bottom'))[0];
  assert.ok(top >= 48, `.panel margin-top ${top}px is below 48px`);
  assert.ok(bottom >= 48, `.panel margin-bottom ${bottom}px is below 48px`);
});

test('spacing rhythm uses 8px fields and gaps no larger than 24px', () => {
  const grid = rules.find((rule) => rule.media === null && rule.selector === '.grid');
  assert.ok(grid, 'missing .grid rule');
  const gridGap = pxValues(decl(grid.body, 'gap'));
  assert.ok(gridGap.length >= 1, '.grid must declare a gap');
  for (const value of gridGap) {
    assert.ok(value <= 24, `.grid gap ${value}px exceeds 24px`);
  }

  const field = rules.find((rule) => rule.media === null && rule.selector === '.field');
  assert.ok(field, 'missing .field rule');
  const fieldGap = pxValues(decl(field.body, 'gap'));
  assert.equal(fieldGap[0], 8, `.field gap ${fieldGap[0]}px is not 8px`);
});

test('every border-radius uses a radius token', () => {
  const radii = [...style.matchAll(/border-radius\s*:\s*([^;]+);/g)].map((match) => match[1].trim());
  assert.ok(radii.length > 0, 'no border-radius declarations found');
  for (const value of radii) {
    assert.match(value, /^var\(--radius-/, `literal border-radius: ${value}`);
  }
});

test('prose blocks are constrained to 45-75ch', () => {
  for (const name of ['.lede', '.panel-intro', '.hint', '.footer-note']) {
    const rule = rules.find(
      (r) =>
        r.media === null &&
        selectors(r.selector).includes(name) &&
        /ch\b/.test(decl(r.body, 'max-width') || ''),
    );
    assert.ok(rule, `missing a ch max-width for ${name}`);
    const match = /([\d.]+)ch/.exec(decl(rule.body, 'max-width'));
    const value = Number(match[1]);
    assert.ok(value >= 45 && value <= 75, `${name} max-width ${value}ch outside 45-75`);
  }
});

test('stylesheet has no centered text or decorative gradients and images', () => {
  const clean = style.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/text-align\s*:\s*center/i.test(clean), 'found text-align: center');
  assert.ok(!/background-image/i.test(clean), 'found background-image');
  assert.ok(!/gradient\s*\(/i.test(clean), 'found a gradient');
});
