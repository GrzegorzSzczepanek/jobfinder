import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import traffit from './traffit.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/traffit.json', import.meta.url)));
const entry = { name: 'Scalo', careers_url: 'https://scalo.traffit.com/career' };
const ad = (name, values) => ({ url: 'https://x.traffit.com/public/an/1', valid_start: '2026-11-01 10:00:00', advert: { name, values } });
const geo = (locality, country = 'Polska') => ({ field_id: 'geolocation', value: JSON.stringify({ locality, country }) });
const run = (data, e = entry) => traffit.fetch(e, { fetchJson: async () => data });

test('detects only https traffit tenants', () => {
  assert.equal(traffit.id, 'traffit');
  assert.equal(traffit.detect(entry).url, 'https://scalo.traffit.com/public/job_posts/published');
  for (const careers_url of ['https://traffit.com/', 'http://scalo.traffit.com/', 'https://evil.com/scalo.traffit.com', 'https://scalo.traffit.com.evil.com/', 5, undefined]) {
    assert.equal(traffit.detect({ name: 'x', careers_url }), null, String(careers_url));
  }
});

test('fetches the published list without following redirects', async () => {
  let seen;
  await traffit.fetch(entry, { fetchJson: async (url, opts) => { seen = [url, opts.redirect]; return []; } });
  assert.deepEqual(seen, ['https://scalo.traffit.com/public/job_posts/published', 'error']);
});

test('rejects an untrusted host and a non-array response', async () => {
  await assert.rejects(run([], { name: 'x', careers_url: 'https://evil.com/' }), /traffit/);
  await assert.rejects(run({ error: 1 }), /traffit/);
});

test('maps the real response', async () => {
  const jobs = await run(fixture);
  assert.equal(jobs.length, fixture.length);
  assert.equal(jobs[0].title, fixture[0].advert.name);
  assert.equal(jobs[0].url, fixture[0].url);
  assert.equal(jobs[0].company, 'Scalo');
  assert.match(jobs[0].location, /Warszawa/);
  assert.ok(Number.isFinite(jobs[0].postedAt));
});

test('location carries work mode, city and country', async () => {
  const [a, b, c, d] = await run([
    ad('A', [geo('Wrocław'), { field_id: 'abc', value: '<p>hybrydowo</p>' }]),
    ad('B', [geo('Berlin', 'Niemcy'), { field_id: 'abc', value: '<p>Praca zdalna</p>' }]),
    ad('C', [{ field_id: 'geolocation', value: 'not json' }, { field_id: 'abc', value: '100% remote' }]),
    ad('D', [geo('Kraków'), { field_id: 'description', value: 'remote teams are mentioned in a long text' }]),
  ]);
  assert.equal(a.location, 'Hybrid, Wrocław, Polska');
  assert.equal(b.location, 'Remote, Berlin, Niemcy');
  assert.equal(c.location, 'Remote');
  assert.equal(d.location, 'Kraków, Polska');
});

test('skips entries without title or url and survives junk', async () => {
  const jobs = await run([null, 1, { url: 'https://x' }, { advert: { name: 'n' } }, ad('Ok', [])]);
  assert.deepEqual(jobs.map((j) => j.title), ['Ok']);
});
