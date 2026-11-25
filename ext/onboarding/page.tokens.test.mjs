import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./page.html', import.meta.url), 'utf8');
const doc = readFileSync(new URL('./design-system.md', import.meta.url), 'utf8');

function parseDecls(block) {
  const map = new Map();
  const re = /--([a-zA-Z0-9-]+)\s*:\s*([^;]+);/g;
  let match;
  while ((match = re.exec(block)) !== null) {
    map.set(`--${match[1]}`, match[2].trim());
  }
  return map;
}

const rootBlock = html.match(/:root\s*\{([\s\S]*?)\}/)[1];
const darkMatch = html.match(
  /@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{\s*:root\s*\{([\s\S]*?)\}\s*\}/,
);
const root = parseDecls(rootBlock);
const dark = parseDecls(darkMatch ? darkMatch[1] : '');

const ACCENT_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];
const NEUTRAL_STEPS = [0, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

function hexToHsl(hex) {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16) / 255;
  const g = parseInt(value.slice(2, 4), 16) / 255;
  const b = parseInt(value.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const light = (max + min) / 2;

  let hue = 0;
  let sat = 0;
  if (delta !== 0) {
    sat = delta / (1 - Math.abs(2 * light - 1));
    switch (max) {
      case r:
        hue = ((g - b) / delta) % 6;
        break;
      case g:
        hue = (b - r) / delta + 2;
        break;
      default:
        hue = (r - g) / delta + 4;
    }
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  return { hue, sat: sat * 100, light: light * 100 };
}

function resolveColor(decls, name) {
  const value = decls.get(name) ?? root.get(name);
  const alias = /^var\((--[a-zA-Z0-9-]+)\)$/.exec(value || '');
  return alias ? (decls.get(alias[1]) ?? root.get(alias[1])) : value;
}

test('10 accent tokens are six-digit hex', () => {
  assert.ok(darkMatch, 'missing dark mode block');
  for (const step of ACCENT_STEPS) {
    const value = root.get(`--c-accent-${step}`);
    assert.match(value, /^#[0-9a-f]{6}$/i, `--c-accent-${step}`);
  }
});

test('12 neutral tokens are six-digit hex', () => {
  for (const step of NEUTRAL_STEPS) {
    const value = root.get(`--c-neutral-${step}`);
    assert.match(value, /^#[0-9a-f]{6}$/i, `--c-neutral-${step}`);
  }
});

test('accent 500/600 hue, saturation and lightness are within range', () => {
  for (const step of [500, 600]) {
    const hsl = hexToHsl(root.get(`--c-accent-${step}`));
    assert.ok(hsl.hue >= 140 && hsl.hue <= 200, `hue ${step}: ${hsl.hue}`);
    assert.ok(hsl.sat >= 20 && hsl.sat <= 65, `sat ${step}: ${hsl.sat}`);
    assert.ok(hsl.light >= 22 && hsl.light <= 50, `light ${step}: ${hsl.light}`);
  }
});

test('accent ramp darkens monotonically from 50 to 900', () => {
  const lights = ACCENT_STEPS.map((step) => hexToHsl(root.get(`--c-accent-${step}`)).light);
  for (let i = 1; i < lights.length; i += 1) {
    assert.ok(lights[i] < lights[i - 1], `step ${ACCENT_STEPS[i]} is not darker`);
  }
});

test('neutral saturation stays at or below 12%', () => {
  for (const step of NEUTRAL_STEPS) {
    const hsl = hexToHsl(root.get(`--c-neutral-${step}`));
    assert.ok(hsl.sat <= 12, `neutral ${step} sat ${hsl.sat}`);
  }
});

test('semantic tokens exist and at least eight alias the ramps', () => {
  const required = [
    '--bg',
    '--surface',
    '--surface-sunken',
    '--text',
    '--text-muted',
    '--text-subtle',
    '--border',
    '--border-strong',
    '--accent',
    '--accent-hover',
    '--accent-active',
    '--on-accent',
    '--focus-ring',
    '--danger',
    '--danger-surface',
    '--success',
    '--success-surface',
  ];
  for (const name of required) {
    assert.ok(root.has(name), `missing ${name}`);
  }
  const aliases = required.filter((name) => /^var\(--c-/.test(root.get(name)));
  assert.ok(aliases.length >= 8, `only ${aliases.length} semantic aliases`);
});

test('spacing scale has the exact 4/8/16/24/32/48/64 values', () => {
  const expected = ['4px', '8px', '16px', '24px', '32px', '48px', '64px'];
  expected.forEach((value, index) => {
    assert.equal(root.get(`--space-${index + 1}`), value, `--space-${index + 1}`);
  });
});

test('radii follow control/card/pill roles and replace literals', () => {
  const control = parseFloat(root.get('--radius-control'));
  const card = parseFloat(root.get('--radius-card'));
  assert.ok(control >= 2 && control <= 4, `control radius ${control}`);
  assert.ok(card >= 5 && card <= 10, `card radius ${card}`);
  assert.notEqual(card, control, 'card and control radii must differ');
  assert.equal(root.get('--radius-pill'), '999px');

  const radii = [...html.matchAll(/border-radius\s*:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(radii.length > 0, 'no border-radius declarations found');
  for (const value of radii) {
    assert.match(value, /var\(--radius-/, `literal border-radius: ${value}`);
  }
});

test('shadows drop downward with positive blur and no glow', () => {
  for (const name of ['--shadow-raised', '--shadow-overlay']) {
    const value = root.get(name);
    assert.ok(value, `missing ${name}`);
    const match = /^0\s+([\d.]+)px\s+([\d.]+)px/.exec(value);
    assert.ok(match, `${name} is not offset downward: ${value}`);
    assert.ok(parseFloat(match[1]) > 0, `${name} y offset`);
    assert.ok(parseFloat(match[2]) > 0, `${name} blur`);
    assert.ok(!/\b0\s+0\b/.test(value), `${name} has a glow offset`);
  }
});

test('dark mode overrides ramps and semantic tokens', () => {
  const neutrals = [...dark.keys()].filter((name) => name.startsWith('--c-neutral-'));
  const accents = [...dark.keys()].filter((name) => name.startsWith('--c-accent-'));
  assert.ok(neutrals.length >= 8, `only ${neutrals.length} dark neutrals`);
  assert.ok(accents.length >= 6, `only ${accents.length} dark accents`);
  for (const name of ['--bg', '--surface', '--text', '--text-muted', '--border', '--accent']) {
    assert.ok(dark.has(name), `dark mode does not override ${name}`);
  }
  const bg = resolveColor(dark, '--bg');
  assert.match(bg, /^#[0-9a-f]{6}$/i, 'dark --bg must resolve to a hex color');
  assert.ok(hexToHsl(bg).light <= 15, `dark --bg lightness ${hexToHsl(bg).light}`);
});

test('.step drops the uppercase overline treatment', () => {
  assert.ok(!/text-transform\s*:\s*uppercase/i.test(html), 'text-transform: uppercase found');
  const rule = /\.step\s*\{([^}]*)\}/.exec(html);
  assert.ok(rule, 'missing .step rule');
  assert.ok(!/text-transform/i.test(rule[1]), '.step still transforms text');
  const spacing = /letter-spacing\s*:\s*([\d.]+)(em|px)/.exec(rule[1]);
  assert.ok(!spacing || parseFloat(spacing[1]) <= 0.02, '.step letter-spacing too wide');
});

test('banned literals and techniques are absent', () => {
  const banned = [
    'indigo',
    'purple',
    'violet',
    'bg-clip-text',
    'blur(',
    'backdrop-filter',
    '#6366f1',
    '#8b5cf6',
    '#a855f7',
    '#f4f1ea',
    '#d97757',
  ];
  const haystack = html.toLowerCase();
  for (const literal of banned) {
    assert.ok(!haystack.includes(literal), `found banned literal: ${literal}`);
  }
});

test('design-system.md documents every custom property and the spacing scale', () => {
  const names = new Set([...root.keys(), ...dark.keys()]);
  for (const name of names) {
    assert.ok(doc.includes(name), `design-system.md missing ${name}`);
  }
  for (const value of ['4px', '8px', '16px', '24px', '32px', '48px', '64px']) {
    assert.ok(doc.includes(value), `design-system.md missing spacing ${value}`);
  }
});
