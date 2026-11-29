import { test } from 'node:test';
import assert from 'node:assert/strict';
import provider, { allowedUrl, playwrightPath } from './careers-page.mjs';

test('blocks non-web, local and address-literal targets', () => {
  assert.ok(allowedUrl('https://acme.pl/kariera'));
  for (const bad of ['file:///etc/passwd', 'http://localhost:3000/', 'http://localhost./', 'http://127.0.0.1/', 'http://[::1]/',
    'http://2130706433/', 'http://router.local/', 'http://db.internal/', 'http://intranet/', 'data:text/html,x', 'nonsense']) {
    assert.equal(allowedUrl(bad), false, bad);
  }
});

test('maps rendered links to jobs and never renders an unsafe page', async () => {
  const seen = [];
  const ctx = { renderLinks: async (u) => { seen.push(u); return [{ href: 'https://acme.pl/kariera/py', text: 'Python Developer' }, { href: 'https://acme.pl/o-nas', text: 'O nas' }]; } };
  const jobs = await provider.fetch({ name: 'Acme', careers_url: 'https://acme.pl/kariera' }, ctx);
  assert.deepEqual(jobs, [{ title: 'Python Developer', url: 'https://acme.pl/kariera/py', company: 'Acme', location: '' }]);
  await assert.rejects(provider.fetch({ name: 'x', careers_url: 'http://127.0.0.1/' }, ctx), /careers-page/);
  assert.equal(seen.length, 1);
});

test('renders at most three pages at once', async () => {
  let now = 0;
  let peak = 0;
  const ctx = { renderLinks: async () => { peak = Math.max(peak, ++now); await new Promise((r) => setTimeout(r, 10)); now -= 1; return []; } };
  await Promise.all(Array.from({ length: 9 }, (_, i) => provider.fetch({ name: 'x', careers_url: `https://acme.pl/k/${i}` }, ctx)));
  assert.equal(peak, 3);
});

test('playwright path defaults to the checkout and follows JOBFINDER_CORE', () => {
  assert.equal(playwrightPath({}), '../../career-ops/node_modules/playwright/index.mjs');
  assert.equal(playwrightPath({ JOBFINDER_CORE: '/x' }), '/x/node_modules/playwright/index.mjs');
});
