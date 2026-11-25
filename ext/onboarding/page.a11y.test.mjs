import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./page.html', import.meta.url), 'utf8');
const style = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/i)[1];

function parseDecls(block) {
  const map = new Map();
  const re = /--([\w-]+)\s*:\s*([^;]+);/g;
  let match;
  while ((match = re.exec(block)) !== null) {
    map.set(`--${match[1]}`, match[2].trim());
  }
  return map;
}

function rootBlocks(css) {
  const merged = new Map();
  for (const block of css.matchAll(/:root\s*\{([\s\S]*?)\}/g)) {
    for (const [name, value] of parseDecls(block[1])) merged.set(name, value);
  }
  return merged;
}

const root = rootBlocks(style);
const darkMatch = style.match(
  /@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{\s*:root\s*\{([\s\S]*?)\}\s*\}/,
);
const dark = new Map([...root, ...(darkMatch ? parseDecls(darkMatch[1]) : [])]);

function resolveHex(decls, name, depth = 0) {
  assert.ok(depth < 10, `var cycle resolving ${name}`);
  const raw = decls.get(name);
  assert.ok(raw, `missing token ${name}`);
  const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(raw);
  if (ref) return resolveHex(decls, ref[1], depth + 1);
  return raw.trim();
}

function luminance(hex) {
  const value = hex.replace('#', '').trim();
  assert.match(value, /^[0-9a-f]{6}$/i, `not a six-digit hex: ${hex}`);
  const channels = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4),
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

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

function mediaMax(media) {
  const match = /max-width\s*:\s*(\d+(?:\.\d+)?)px/.exec(media || '');
  return match ? Number(match[1]) : null;
}

test('focus-visible rules cover every interactive control and never remove the outline', () => {
  const focusCount = (style.match(/:focus-visible/g) || []).length;
  assert.ok(focusCount >= 4, `expected at least 4 :focus-visible rules, found ${focusCount}`);
  assert.ok(!/outline\s*:\s*none/i.test(style), 'outline: none must not appear');

  const focusRules = rules.filter((rule) => rule.selector.includes(':focus-visible'));
  for (const target of ['input', 'textarea', 'button', 'a']) {
    const rule = focusRules.find((r) =>
      selectors(r.selector).some((sel) => {
        const base = sel.replace(/:focus-visible$/, '');
        return base === target;
      }),
    );
    assert.ok(rule, `missing :focus-visible rule for ${target}`);
    const outline = decl(rule.body, 'outline');
    assert.ok(outline, `${target} focus rule has no outline`);
    assert.match(outline, /2px\s+solid\s+var\(--focus-ring\)/, `${target} outline: ${outline}`);
    assert.equal(decl(rule.body, 'outline-offset'), '2px', `${target} outline-offset`);
  }

  const fileRule = focusRules.find((r) => r.selector.includes('::file-selector-button'));
  assert.ok(fileRule, 'missing :focus-visible rule for ::file-selector-button');
  assert.match(
    decl(fileRule.body, 'outline') || '',
    /2px\s+solid\s+var\(--focus-ring\)/,
    'file-selector-button outline must use --focus-ring',
  );
});

const CONTRAST_PAIRS = [
  ['--text', '--bg', 4.5],
  ['--text-muted', '--surface', 4.5],
  ['--text-subtle', '--surface', 4.5],
  ['--on-accent', '--accent', 4.5],
  ['--focus-ring', '--bg', 3.0],
];

test('light and dark token pairs meet WCAG AA contrast', () => {
  assert.ok(darkMatch, 'missing prefers-color-scheme dark block');
  for (const [mode, decls] of [
    ['light', root],
    ['dark', dark],
  ]) {
    for (const [fg, bg, min] of CONTRAST_PAIRS) {
      const ratio = contrast(resolveHex(decls, fg), resolveHex(decls, bg));
      assert.ok(
        ratio >= min,
        `${mode}: ${fg} on ${bg} = ${ratio.toFixed(2)} < ${min}`,
      );
    }
  }
});

test('the busy state is visible and token driven', () => {
  const busy = rules.find(
    (rule) =>
      rule.media === null &&
      selectors(rule.selector).some((sel) => /\[aria-busy=["']?true["']?\]/.test(sel)),
  );
  assert.ok(busy, 'missing [aria-busy="true"] rule');
  assert.equal(decl(busy.body, 'cursor'), 'progress', 'busy form must use cursor: progress');

  const indicator = rules.find(
    (rule) =>
      rule.media === null &&
      selectors(rule.selector).some((sel) => /\[aria-busy=["']?true["']?\]/.test(sel) && /::(after|before)/.test(sel)),
  );
  assert.ok(indicator, 'missing a subtle loading indicator for [aria-busy="true"]');
  assert.match(decl(indicator.body, 'background') || '', /var\(--/, 'indicator must use a token color');
  assert.ok(!/gradient\s*\(/i.test(decl(indicator.body, 'background') || ''), 'indicator must not use a gradient');
});

test('disabled buttons use tokens instead of a single opacity', () => {
  const disabled = rules.find(
    (rule) => rule.media === null && rule.selector === 'button:disabled',
  );
  assert.ok(disabled, 'missing button:disabled rule');
  for (const prop of ['background', 'color', 'border-color']) {
    assert.match(decl(disabled.body, prop) || '', /var\(--/, `button:disabled ${prop} must use a token`);
  }
  assert.notEqual(decl(disabled.body, 'opacity'), '0.55', 'button:disabled must not rely on opacity 0.55');
});

test('status messages are token styled and distinct from errors', () => {
  const message = rules.find(
    (rule) =>
      rule.media === null &&
      selectors(rule.selector).includes('.message') &&
      decl(rule.body, 'background') !== null,
  );
  assert.ok(message, 'missing a .message rule with its own background');

  const error = rules.find(
    (rule) =>
      rule.media === null &&
      selectors(rule.selector).includes('.message-error') &&
      decl(rule.body, 'background') !== null,
  );
  assert.ok(error, 'missing .message-error rule with a background');

  const statusBg = resolveHex(root, /var\((--[\w-]+)\)/.exec(decl(message.body, 'background'))[1]);
  const errorBg = resolveHex(root, /var\((--[\w-]+)\)/.exec(decl(error.body, 'background'))[1]);
  assert.notEqual(statusBg.toLowerCase(), errorBg.toLowerCase(), 'status and error backgrounds must differ');

  const empty = rules.find(
    (rule) => rule.media === null && rule.selector === '.message:empty',
  );
  assert.ok(empty, 'missing .message:empty rule');
  assert.equal(decl(empty.body, 'display'), 'none', '.message:empty must stay hidden');

  const hidden = rules.find(
    (rule) => rule.media === null && rule.selector === '.result[hidden]',
  );
  assert.ok(hidden, 'missing .result[hidden] rule');
  assert.equal(decl(hidden.body, 'display'), 'none', '.result[hidden] must stay hidden');

  const result = rules.find((rule) => rule.media === null && rule.selector === '.result');
  assert.ok(result, 'missing .result rule');
  assert.match(decl(result.body, 'background') || '', /var\(--/, '.result must have a semantic background token');
  assert.equal(decl(result.body, 'overflow-wrap'), 'anywhere', '.result must wrap long values');
});

test('small screens collapse the grid and stretch actions', () => {
  const narrow = rules.find((rule) => {
    const max = mediaMax(rule.media);
    return (
      max !== null &&
      max <= 420 &&
      selectors(rule.selector).includes('.grid') &&
      decl(rule.body, 'grid-template-columns') === '1fr'
    );
  });
  assert.ok(narrow, 'missing <=420px .grid { grid-template-columns: 1fr }');

  const actions = rules.find((rule) => {
    const max = mediaMax(rule.media);
    return max !== null && max <= 420 && rule.selector === '.actions button' && decl(rule.body, 'width') === '100%';
  });
  assert.ok(actions, 'missing <=420px .actions button { width: 100% }');

  const padding = rules.find((rule) => {
    const max = mediaMax(rule.media);
    return max !== null && max <= 420 && rule.selector === '.panel';
  });
  assert.ok(padding, 'missing <=420px .panel rule');
  const value = decl(padding.body, 'padding') || '';
  const token = /var\((--space-\d+)\)/.exec(value);
  const resolved = token ? root.get(token[1]) : value;
  assert.ok(Number.parseFloat(resolved) <= 16, `.panel padding must be <= 16px, got ${resolved}`);

  const controls = rules.find(
    (rule) =>
      rule.media === null &&
      selectors(rule.selector).includes('input') &&
      selectors(rule.selector).includes('textarea') &&
      selectors(rule.selector).includes('select'),
  );
  assert.ok(controls, 'missing input/textarea/select rule');
  assert.equal(decl(controls.body, 'min-width'), '0', 'controls must set min-width: 0');
});

test('no min-width above 375px, flex-safe box sizing, and no nowrap blocks', () => {
  for (const rule of rules) {
    const value = decl(rule.body, 'min-width');
    if (value === null) continue;
    const resolved = value.replace(/var\(\s*(--[\w-]+)\s*\)/g, (_, name) => root.get(name) ?? '');
    for (const match of resolved.matchAll(/(\d+(?:\.\d+)?)px/g)) {
      assert.ok(Number(match[1]) <= 375, `min-width ${match[1]}px exceeds 375px in "${rule.selector}"`);
    }
  }

  const universal = rules.find((rule) => rule.media === null && rule.selector === '*');
  assert.ok(universal, 'missing * rule');
  assert.equal(decl(universal.body, 'box-sizing'), 'border-box', '* must set box-sizing: border-box');

  assert.ok(!/white-space\s*:\s*nowrap/i.test(style), 'white-space: nowrap must not appear');
});
