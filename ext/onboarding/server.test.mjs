// Needs a career-ops checkout (../../career-ops); writes only into a temporary data folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSetupServer } from './server.mjs';

const installed = existsSync(new URL('../../career-ops/onboard-write.mjs', import.meta.url));

const start = async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'setup-'));
  const { server, token } = createSetupServer({ root });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const call = (path, { method = 'POST', headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers: { 'x-csrf-token': token, ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c)).on('end', () => resolve({ status: res.statusCode, data, headers: res.headers }));
    });
    req.on('error', reject);
    req.end(body);
  });
  t.after(() => server.close());
  return { root, token, port, call };
};

const form = {
  full_name: 'Jan Testowy', email: 'jan@example.com', phone: '', city: 'Wrocław', country: 'Poland', linkedin: '', github: '',
  years_of_experience: '1', roles: 'Python Developer', levels: ['intern', 'junior'], keywords: 'Python, AI', excluded: 'PHP',
  cities: 'Wrocław', remote: true, salary: '', about: '', cv_text: '# CV -- Jan Testowy\n\n## Skills\n\n- Python',
};

test('rejects foreign hosts, origins and missing tokens before writing anything', async (t) => {
  const s = await start(t);
  const upload = '/api/upload?kind=cv&name=a.txt';
  assert.equal((await s.call('/', { method: 'GET', headers: { host: 'evil.example' } })).status, 403);
  assert.equal((await s.call(upload, { headers: { 'x-csrf-token': 'x'.repeat(48) }, body: 'a' })).status, 403);
  assert.equal((await s.call(upload, { headers: { 'x-csrf-token': '' }, body: 'a' })).status, 403);
  assert.equal((await s.call(upload, { headers: { origin: 'https://evil.example' }, body: 'a' })).status, 403);
  assert.ok(!existsSync(join(s.root, 'documents')));
  const page = await s.call('/', { method: 'GET' });
  assert.ok(page.data.includes(s.token) && !page.data.includes('__CSRF_TOKEN__'));
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
});

test('serves a per-response CSP nonce shared by the inline script and style', async (t) => {
  const s = await start(t);
  const first = await s.call('/', { method: 'GET' });
  const csp = first.headers['content-security-policy'];
  const nonce = csp.match(/script-src 'nonce-([^']+)'/)[1];
  assert.ok(nonce.length >= 16);
  assert.ok(csp.includes(`style-src 'nonce-${nonce}'`));
  assert.ok(!/script-src[^;]*unsafe-inline/.test(csp));
  assert.ok(first.data.includes(`<script nonce="${nonce}">`));
  assert.ok(first.data.includes(`<style nonce="${nonce}">`));
  assert.ok(!first.data.includes('__CSP_NONCE__'));

  const second = await s.call('/', { method: 'GET' });
  const nonce2 = second.headers['content-security-policy'].match(/script-src 'nonce-([^']+)'/)[1];
  assert.notEqual(nonce, nonce2);
  assert.ok(second.data.includes(`<script nonce="${nonce2}">`));
  assert.ok(!second.data.includes(`nonce="${nonce}"`));
});

test('uploads, validates and accepts a resent template', async (t) => {
  const s = await start(t);
  assert.equal((await s.call('/api/upload?kind=cv&name=a.exe', { body: 'a' })).status, 400);
  const tex = '/api/upload?kind=latex&name=r.tex';
  assert.equal((await s.call(tex, { body: 'one' })).status, 200);
  assert.equal((await s.call(tex, { body: 'one' })).status, 200);
  assert.equal((await s.call(tex, { body: 'two' })).status, 400);
  const bad = await s.call('/api/setup', { body: JSON.stringify({ ...form, email: 'x' }) });
  assert.equal(bad.status, 400);
  assert.match(bad.data, /email/);
  assert.equal((await s.call('/api/setup', { body: '{' })).status, 400);
  assert.equal((await s.call('/api/scan')).status, 400);
});

test('upload errors never leak the root directory path', async (t) => {
  const s = await start(t);
  const outside = mkdtempSync(join(tmpdir(), 'outside-'));
  mkdirSync(join(s.root, 'documents'));
  symlinkSync(outside, join(s.root, 'documents', 'cv'));
  const refusal = await s.call('/api/upload?kind=cv&name=a.pdf', { body: '%PDF-1.7 x' });
  assert.equal(refusal.status, 400);
  assert.ok(!refusal.data.includes(s.root), refusal.data);
  assert.ok(!refusal.data.includes(outside), refusal.data);
  const unsupported = await s.call('/api/upload?kind=cv&name=a.exe', { body: 'a' });
  assert.equal(unsupported.status, 400);
  assert.ok(!unsupported.data.includes(s.root), unsupported.data);
});

test('a full setup writes a usable profile and keeps it on a second run', { skip: !installed, timeout: 120_000 }, async (t) => {
  const s = await start(t);
  const first = await s.call('/api/setup', { body: JSON.stringify(form) });
  assert.equal(first.status, 200, first.data);
  const profile = readFileSync(join(s.root, 'config', 'profile.yml'), 'utf8');
  const portals = readFileSync(join(s.root, 'portals.yml'), 'utf8');
  assert.match(profile, /Jan Testowy/);
  assert.match(portals, /location_filter:\n {2}always_allow:\n {4}- "Wrocław"/);
  const yaml = await import('../../career-ops/node_modules/js-yaml/dist/js-yaml.mjs');
  const { positive, negative } = yaml.load(portals).title_filter;
  assert.deepEqual(['Junior', 'word:Intern', 'Internship'].filter((n) => negative.includes(n)), []);
  assert.ok(negative.includes('word:Senior') && negative.includes('PHP') && positive.includes('Python Developer'));
  assert.match(readFileSync(join(s.root, 'cv.md'), 'utf8'), /Jan Testowy/);
  assert.ok(existsSync(join(s.root, 'data', 'applications.md')));
  assert.ok(existsSync(join(s.root, 'modes', '_profile.md')), 'templates initialised');

  const second = JSON.parse((await s.call('/api/setup', { body: JSON.stringify({ ...form, full_name: 'Ktoś Inny' }) })).data);
  assert.ok(second.kept.length > 0);
  assert.equal(readFileSync(join(s.root, 'config', 'profile.yml'), 'utf8'), profile);
});

test('setup writes the profile files with mode 0600', { skip: !installed, timeout: 120_000 }, async (t) => {
  const s = await start(t);
  assert.equal((await s.call('/api/setup', { body: JSON.stringify(form) })).status, 200);
  for (const name of ['portals.yml', join('data', 'applications.md')]) {
    assert.equal(statSync(join(s.root, name)).mode & 0o777, 0o600, name);
  }
});
