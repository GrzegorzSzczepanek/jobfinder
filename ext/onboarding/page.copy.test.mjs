import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const pageUrl = new URL('./page.html', import.meta.url);
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

function loadPattern() {
  try {
    return execFileSync('git', ['-C', repoRoot, 'show', 'HEAD:ext/onboarding/page.html'], {
      encoding: 'utf8',
    });
  } catch {
    return readFileSync(pageUrl, 'utf8');
  }
}

function decodeEntities(text) {
  return text
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#10;/g, '\n')
    .replace(/&amp;/g, '&');
}

function normalize(text) {
  return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

function extractTextNodes(html) {
  const withoutStyle = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  const scriptBodies = [];
  const withoutScripts = withoutStyle.replace(
    /<script\b[^>]*>([\s\S]*?)<\/script>/gi,
    (match, body) => {
      scriptBodies.push(body);
      return '\n';
    },
  );
  const chunks = withoutScripts.replace(/<[^>]*>/g, '\n').split('\n');
  return [...chunks, ...scriptBodies]
    .map(normalize)
    .filter((node) => node.length >= 2);
}

const pattern = loadPattern();
const current = readFileSync(pageUrl, 'utf8');
const expectedNodes = [...new Set(extractTextNodes(pattern))];
const currentNodes = [...new Set(extractTextNodes(current))];
const normalizedCurrent = normalize(current);

test('every string from the locked pattern still appears in page.html', () => {
  assert.ok(expectedNodes.length > 0, 'pattern produced no text nodes');
  for (const node of expectedNodes) {
    assert.ok(normalizedCurrent.includes(node), `missing copy: ${node}`);
  }
});

test('page.html contains no text node outside the locked pattern', () => {
  const expected = new Set(expectedNodes);
  for (const node of currentNodes) {
    assert.ok(expected.has(node), `unexpected new copy: ${node}`);
  }
});

test('control points are present literally', () => {
  const points = [
    'Pierwsze uruchomienie',
    'Kilka pytań o Ciebie i Twoje poszukiwania',
    'Krok 1 z 3',
    'Krok 2 z 3',
    'Krok 3 z 3',
    'O Tobie',
    'Czego szukasz',
    'Pliki',
    'Zapisz i ustaw',
    'Szukaj ofert',
    'Gotowe',
    'Zapisywanie…',
    'Szukam ofert…',
    'Ten formularz zapisuje dane tylko na tym komputerze.',
  ];
  for (const point of points) {
    assert.ok(current.includes(point), `missing control point: ${point}`);
  }
});

test('form field contract is unchanged', () => {
  const names = [
    'full_name',
    'email',
    'phone',
    'city',
    'country',
    'linkedin',
    'github',
    'years_of_experience',
    'roles',
    'keywords',
    'excluded',
    'cities',
    'remote',
    'salary',
    'about',
    'cv_text',
  ];
  for (const name of names) {
    assert.ok(current.includes(`name="${name}"`), `missing field: name="${name}"`);
  }

  const levelValues = [...current.matchAll(/<input\b[^>]*name="levels"[^>]*>/g)]
    .map((match) => match[0].match(/value="([^"]*)"/))
    .filter(Boolean)
    .map((match) => match[1]);
  assert.deepEqual(
    [...new Set(levelValues)].sort(),
    ['intern', 'junior', 'mid', 'senior'],
    'levels values changed',
  );

  const fileKinds = [...current.matchAll(/<input\b[^>]*type="file"[^>]*>/g)]
    .map((match) => match[0].match(/data-kind="([^"]*)"/))
    .filter(Boolean)
    .map((match) => match[1]);
  assert.deepEqual(
    [...new Set(fileKinds)].sort(),
    ['cv', 'diplomas', 'latex', 'linkedin', 'references'],
    'file data-kind values changed',
  );

  const labelTargets = [...current.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.ok(labelTargets.length > 0, 'no labels found');
  for (const target of labelTargets) {
    assert.ok(current.includes(`id="${target}"`), `label for="${target}" has no matching id`);
  }
});
