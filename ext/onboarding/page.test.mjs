import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./page.html', import.meta.url), 'utf8');

test('is a self-contained Polish page', () => {
  assert.match(html, /<html lang="pl">/);
  assert.match(html, /<meta name="viewport"/);
  assert.ok(!/<(script|link|img|iframe)[^>]+(src|href)=["']?(https?:)?\/\//i.test(html), 'no external resources');
  assert.ok(!/\son[a-z]+=/i.test(html), 'no inline event handlers');
  assert.ok(!/innerHTML|insertAdjacentHTML|document\.write|eval\(/.test(html), 'no HTML injection sinks');
});

test('has every form field and upload', () => {
  for (const name of ['full_name', 'email', 'phone', 'city', 'country', 'linkedin', 'github', 'years_of_experience', 'roles', 'keywords', 'excluded', 'cities', 'remote', 'salary', 'about', 'cv_text']) {
    assert.match(html, new RegExp(`name="${name}"`), name);
  }
  for (const level of ['intern', 'junior', 'mid', 'senior']) assert.match(html, new RegExp(`name="levels"[^>]*value="${level}"|value="${level}"[^>]*name="levels"`), level);
  for (const kind of ['cv', 'linkedin', 'diplomas', 'references', 'latex']) assert.match(html, new RegExp(`type="file"[^>]*data-kind="${kind}"|data-kind="${kind}"[^>]*type="file"`), kind);
  assert.match(html, /<label/);
});

test('talks to the local API with the CSRF token', () => {
  assert.ok(html.includes('__CSRF_TOKEN__'));
  for (const part of ["'/api/upload'", "'/api/setup'", "'/api/scan'", "'x-csrf-token'"]) assert.ok(html.includes(part) || html.includes(part.replaceAll("'", '"')), part);
});

test('builds the CSRF header in exactly one place', () => {
  const script = html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/i)[1];
  assert.equal((script.match(/x-csrf-token/gi) || []).length, 1);
  const helper = script.match(/function authHeaders\([\s\S]*?\n  \}/);
  assert.ok(helper, 'authHeaders helper exists');
  assert.match(helper[0], /x-csrf-token/i);
});
