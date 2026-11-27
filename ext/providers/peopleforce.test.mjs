import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import peopleforce from './peopleforce.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/peopleforce.json', import.meta.url)));
const entry = { name: 'Univio', careers_url: 'https://univio.peopleforce.io/careers' };
const run = (data, e = entry) => peopleforce.fetch(e, { fetchJson: async () => data });

test('detects only https peopleforce tenants', () => {
  assert.equal(peopleforce.id, 'peopleforce');
  assert.equal(peopleforce.detect(entry).url, 'https://univio.peopleforce.io/careers.json');
  for (const careers_url of ['https://peopleforce.io/careers', 'http://univio.peopleforce.io/', 'https://univio.peopleforce.io.evil.com/', 'https://evil.com/x.peopleforce.io', 7, undefined]) {
    assert.equal(peopleforce.detect({ name: 'x', careers_url }), null, String(careers_url));
  }
});

test('requests careers.json without following redirects', async () => {
  let seen;
  await peopleforce.fetch(entry, { fetchJson: async (url, o) => { seen = [url, o.redirect]; return []; } });
  assert.deepEqual(seen, ['https://univio.peopleforce.io/careers.json', 'error']);
});

test('rejects an untrusted host and a non-array response', async () => {
  await assert.rejects(run([], { name: 'x', careers_url: 'https://evil.com' }), /peopleforce/);
  await assert.rejects(run({ jobs: [] }), /peopleforce/);
});

test('maps the real response', async () => {
  // The fixture holds two tenants; only the entry's own postings count.
  const own = fixture.filter((j) => j.vacancy_url.startsWith('https://univio.peopleforce.io/'));
  const jobs = await run(fixture);
  assert.equal(jobs.length, own.length);
  assert.deepEqual(jobs[0], { title: fixture[0].title, url: fixture[0].vacancy_url, company: 'Univio', location: '', postedAt: fixture[0].created_at });
});

test('location accepts a string or a named object; bad entries and foreign urls are skipped', async () => {
  const ok = { title: 'A', vacancy_url: 'https://univio.peopleforce.io/careers/v/1-a' };
  const jobs = await run([null, 3, { title: 'no url' }, { ...ok, title: '' }, { ...ok, vacancy_url: 'https://evil.com/v/1' }, { ...ok, vacancy_url: 'javascript:1' },
    { ...ok, location: 'Wrocław' }, { ...ok, location: { id: 1, name: 'Remote' } }, { ...ok, location: 42, created_at: 'x' }]);
  assert.deepEqual(jobs.map((j) => j.location), ['Wrocław', 'Remote', '']);
  assert.ok(!('postedAt' in jobs[2]));
});

test('another tenant\'s url is not accepted', async () => {
  assert.deepEqual(await run([{ title: 'A', vacancy_url: 'https://other.peopleforce.io/careers/v/1' }]), []);
});
