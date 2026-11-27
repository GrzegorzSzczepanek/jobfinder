import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./page.html', import.meta.url), 'utf8');
const style = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/i)[1];
const css = style.replace(/\/\*[\s\S]*?\*\//g, '');

const REDUCE = /prefers-reduced-motion\s*:\s*reduce/i;
const MAX_MS = 200;

function walk(source, media = []) {
  const nodes = [];
  let i = 0;
  while (i < source.length) {
    const open = source.indexOf('{', i);
    if (open === -1) break;
    const prelude = source.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < source.length && depth > 0) {
      if (source[j] === '{') depth += 1;
      else if (source[j] === '}') depth -= 1;
      j += 1;
    }
    const body = source.slice(open + 1, j - 1);

    if (/^@media\b/.test(prelude)) {
      nodes.push({ type: 'media', prelude, body, media });
      nodes.push(...walk(body, [...media, prelude]));
    } else if (/^@keyframes\b/.test(prelude)) {
      nodes.push({ type: 'keyframes', prelude, body, media });
    } else if (!prelude.startsWith('@')) {
      nodes.push({ type: 'rule', selector: prelude, body, media });
    }
    i = j;
  }
  return nodes;
}

const nodes = walk(css);
const keyframes = nodes.filter((node) => node.type === 'keyframes');
const rules = nodes.filter((node) => node.type === 'rule');
const inReduce = (node) => node.media.some((media) => REDUCE.test(media));

function animationDeclarations(body) {
  const found = [];
  const re = /(?:^|[;{\s])(animation)\s*:\s*([^;]+)/gi;
  let match;
  while ((match = re.exec(body)) !== null) found.push(match[2].trim());
  return found;
}

function timeDeclarations(body) {
  const found = [];
  const re = /(?:^|[;{\s])(transition|animation)\s*:\s*([^;]+)/gi;
  let match;
  while ((match = re.exec(body)) !== null) {
    for (const time of match[2].matchAll(/(\d*\.?\d+)(ms|s)\b/g)) {
      found.push({ property: match[1], raw: time[0], ms: time[2] === 's' ? Number(time[1]) * 1000 : Number(time[1]) });
    }
  }
  return found;
}

test('has at most two @keyframes blocks', () => {
  assert.ok(keyframes.length >= 1, 'missing @keyframes');
  assert.ok(keyframes.length <= 2, `found ${keyframes.length} @keyframes blocks (max 2)`);
});

test('has at most two animation declarations outside the reduced-motion block', () => {
  const count = rules
    .filter((rule) => !inReduce(rule))
    .reduce((sum, rule) => sum + animationDeclarations(rule.body).length, 0);
  assert.ok(count >= 1, 'missing animation declarations');
  assert.ok(count <= 2, `found ${count} animation declarations (max 2)`);
});

test('a single entrance animation fades in once with ease-out', () => {
  const entrance = rules.find(
    (rule) => !inReduce(rule) && /animation\s*:[^;]*\benter-fade\b/i.test(rule.body),
  );
  assert.ok(entrance, 'missing an entrance animation');
  const value = animationDeclarations(entrance.body)[0];
  assert.match(value, /ease-out/i, 'entrance animation must use ease-out');
  assert.ok(!/infinite/i.test(value), 'entrance animation must run once');
  const seconds = value.match(/(\d*\.?\d+)(ms|s)\b/);
  const ms = seconds[2] === 's' ? Number(seconds[1]) * 1000 : Number(seconds[1]);
  assert.ok(ms <= MAX_MS, `entrance animation ${ms}ms exceeds ${MAX_MS}ms`);

  const frames = keyframes.find((node) => /@keyframes\s+enter-fade\b/.test(node.prelude));
  assert.ok(frames, 'missing enter-fade keyframes');
  assert.match(frames.body, /opacity\s*:\s*0/i);
  assert.match(frames.body, /translateY\(\s*8px\s*\)/i);
  assert.match(frames.body, /translateY\(\s*0\s*\)/i);
});

test('declares a reduced-motion block disabling animation and transition', () => {
  const reduce = nodes.find((node) => node.type === 'media' && REDUCE.test(node.prelude));
  assert.ok(reduce, 'missing @media (prefers-reduced-motion: reduce)');
  assert.match(reduce.body, /animation\s*:\s*none/i, 'reduced-motion must set animation: none');
  assert.match(reduce.body, /transition\s*:\s*none/i, 'reduced-motion must set transition: none');
});

test('every transition and animation duration is at most 200ms', () => {
  for (const rule of rules) {
    for (const time of timeDeclarations(rule.body)) {
      assert.ok(
        time.ms <= MAX_MS,
        `${rule.selector}: ${time.property} duration ${time.raw} exceeds ${MAX_MS}ms`,
      );
    }
  }
});

test('keyframes only animate opacity and transform', () => {
  const allowed = new Set(['opacity', 'transform', 'rotate']);
  for (const node of keyframes) {
    for (const match of node.body.matchAll(/([a-zA-Z-]+)\s*:/g)) {
      const property = match[1].toLowerCase();
      assert.ok(
        allowed.has(property),
        `${node.prelude}: keyframes animate "${property}" (allowed: opacity, transform, rotate)`,
      );
    }
  }
});

test('does not use will-change', () => {
  assert.ok(!/will-change\s*:/i.test(css), 'will-change is not allowed');
});

test('infinite animations only appear inside an [aria-busy] rule', () => {
  for (const rule of rules) {
    if (!/\binfinite\b/i.test(rule.body)) continue;
    assert.match(
      rule.selector,
      /\[aria-busy=["']?true["']?\]/,
      `infinite animation outside [aria-busy]: ${rule.selector}`,
    );
  }
});
