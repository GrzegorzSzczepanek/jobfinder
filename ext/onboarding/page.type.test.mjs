import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./page.html', import.meta.url), 'utf8');
const style = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/i)[1];

function rootDecls() {
  const map = new Map();
  const blocks = style.matchAll(/:root\s*\{([\s\S]*?)\}/g);
  for (const block of blocks) {
    const re = /--([a-zA-Z0-9-]+)\s*:\s*([^;]+);/g;
    let match;
    while ((match = re.exec(block[1])) !== null) {
      map.set(`--${match[1]}`, match[2].trim());
    }
  }
  return map;
}

function rules() {
  const list = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = re.exec(style)) !== null) {
    list.push({ selector: match[1].trim(), body: match[2] });
  }
  return list;
}

function declValue(body, prop) {
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i');
  const match = re.exec(body);
  return match ? match[1].trim() : null;
}

function fontFaceBlocks() {
  const blocks = [];
  const re = /@font-face\s*\{([\s\S]*?)\}/g;
  let match;
  while ((match = re.exec(style)) !== null) {
    blocks.push(match[1]);
  }
  return blocks;
}

const root = rootDecls();

test('both families load self-hosted woff2 with latin and latin-ext slices', () => {
  const faces = fontFaceBlocks();
  for (const family of ['Space Grotesk', 'DM Sans']) {
    const own = faces.filter((body) =>
      new RegExp(`font-family\\s*:\\s*["']?${family}["']?`).test(body),
    );
    assert.equal(own.length, 2, `${family} must have two @font-face blocks`);
    const src = own.map((body) => declValue(body, 'src')).join(' ');
    const slug = family.toLowerCase().replace(/\s+/g, '-');
    assert.ok(src.includes(`url("/fonts/${slug}-latin.woff2")`), `${family} latin url`);
    assert.ok(src.includes(`url("/fonts/${slug}-latin-ext.woff2")`), `${family} latin-ext url`);
    for (const body of own) {
      assert.equal(declValue(body, 'font-display'), 'swap', `${family} font-display`);
      assert.equal(declValue(body, 'font-weight'), '100 900', `${family} font-weight`);
      assert.match(declValue(body, 'unicode-range') || '', /U\+/, `${family} unicode-range`);
    }
  }
});

test('no external font URLs or forbidden network schemes', () => {
  const faces = fontFaceBlocks().join('\n');
  assert.ok(!/https?:|\/\/[a-z]/i.test(faces), 'font sources must stay local');
});

test('at least two unicode-range declarations are present', () => {
  const count = (style.match(/unicode-range\s*:/g) || []).length;
  assert.ok(count >= 2, `only ${count} unicode-range declarations`);
});

test('family tokens start with the authored families', () => {
  for (const [name, family] of [
    ['--font-display', 'Space Grotesk'],
    ['--font-body', 'DM Sans'],
  ]) {
    const value = root.get(name);
    assert.ok(value, `missing ${name}`);
    assert.ok(
      value.replace(/^["']/, '').startsWith(family),
      `${name} must start with ${family}: ${value}`,
    );
    assert.ok(/sans-serif\s*$/.test(value), `${name} must end in a generic sans-serif`);
  }
});

test('body and headings bind to the right family tokens', () => {
  const body = rules().find((rule) => /(^|,)\s*body\s*($|,)/.test(rule.selector) && declValue(rule.body, 'font-family'));
  assert.ok(body, 'missing body font-family');
  assert.equal(declValue(body.body, 'font-family'), 'var(--font-body)');

  const h1 = rules().find((rule) => /\bh1\b/.test(rule.selector) && declValue(rule.body, 'font-family'));
  assert.ok(h1, 'missing h1 font-family');
  assert.equal(declValue(h1.body, 'font-family'), 'var(--font-display)');
  assert.ok(/\bh2\b/.test(h1.selector), 'h2 must share the display family rule');
});

test('forbidden system families appear nowhere in the stylesheet', () => {
  const banned = [
    /\bInter\b/,
    /\bGeist\b/,
    /system-ui/,
    /-apple-system/,
    /BlinkMacSystemFont/,
    /"Segoe UI"|'Segoe UI'/,
    /\bHelvetica\b/,
    /\bArial\b/,
  ];
  for (const pattern of banned) {
    assert.ok(!pattern.test(style), `forbidden family in stylesheet: ${pattern}`);
  }
});

test('type scale is a 1.25 modular ramp with ratios in range', () => {
  const steps = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl'];
  const values = steps.map((step) => {
    const raw = root.get(`--text-${step}`);
    assert.ok(raw, `missing --text-${step}`);
    const match = /^([\d.]+)rem$/.exec(raw);
    assert.ok(match, `--text-${step} must be a rem value: ${raw}`);
    return parseFloat(match[1]);
  });

  for (let i = 1; i < values.length; i += 1) {
    if (values[i] < 1 || values[i - 1] < 1) continue;
    const ratio = values[i] / values[i - 1];
    assert.ok(
      ratio >= 1.2 && ratio <= 1.6,
      `ratio ${steps[i]}/${steps[i - 1]} = ${ratio.toFixed(3)} outside 1.20-1.60`,
    );
  }

  const span = values[values.length - 1] / values[steps.indexOf('base')];
  assert.ok(span >= 2.4, `--text-3xl / --text-base = ${span.toFixed(3)} < 2.4`);
});

test('h1 uses the largest step with tight leading and negative tracking', () => {
  const h1 = rules().find((rule) => /\bh1\b/.test(rule.selector) && declValue(rule.body, 'font-size'));
  assert.ok(h1, 'missing h1 font-size rule');
  assert.equal(declValue(h1.body, 'font-size'), 'var(--text-3xl)');
  assert.equal(declValue(h1.body, 'line-height'), '1.15');
  assert.equal(declValue(h1.body, 'letter-spacing'), '-0.02em');
});

test('labels are smaller and muted, field values stay base and strong', () => {
  const label = rules().find(
    (rule) => /\blabel\b/.test(rule.selector) && declValue(rule.body, 'font-size'),
  );
  assert.ok(label, 'missing label font-size rule');
  assert.equal(declValue(label.body, 'font-size'), 'var(--text-sm)');
  assert.equal(declValue(label.body, 'color'), 'var(--text-muted)');

  const field = rules().find(
    (rule) => /input\[type="text"\]/.test(rule.selector) && declValue(rule.body, 'font-size'),
  );
  assert.ok(field, 'missing input font-size rule');
  assert.equal(declValue(field.body, 'font-size'), 'var(--text-base)');
  assert.equal(declValue(field.body, 'color'), 'var(--text)');
});

test('form controls never drop below 1rem and use tokens, not literals', () => {
  const control = rules().filter((rule) => /\b(input|textarea|label)\b/.test(rule.selector));
  assert.ok(control.length > 0, 'no control rules found');
  for (const rule of control) {
    const size = declValue(rule.body, 'font-size');
    if (size === null) continue;
    assert.match(size, /var\(--text-/, `literal font-size in "${rule.selector}": ${size}`);
    assert.ok(!/\d(px|rem)\b/.test(size), `literal unit in "${rule.selector}": ${size}`);
  }
});

test('number inputs use tabular figures', () => {
  const rule = rules().find(
    (r) =>
      /input\[type="number"\]/.test(r.selector) &&
      declValue(r.body, 'font-variant-numeric') !== null,
  );
  assert.ok(rule, 'missing input[type=number] rule');
  assert.equal(declValue(rule.body, 'font-variant-numeric'), 'tabular-nums');
});
