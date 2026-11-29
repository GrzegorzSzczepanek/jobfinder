import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATS_DOMAINS, RECRUITMENT_HOSTS } from './ats-domains.mjs';
import { findJobs } from './find.mjs';
import { extractJobLinks } from './links.mjs';

test('registry is the single source of hosts for both consumers', () => {
  assert.deepEqual(RECRUITMENT_HOSTS, ATS_DOMAINS.map(([domain]) => domain));
});

test('find recognises every registry host', async () => {
  const html = ATS_DOMAINS
    .map(([domain]) => `<a href="https://jobs.${domain}/offer/1">x</a>`)
    .join('');
  const net = {
    fetchText: async (url) => {
      if (url === 'https://acme.pl/') return html;
      throw new Error('HTTP 404');
    },
  };
  const result = await findJobs('https://acme.pl/', net);
  const expected = ATS_DOMAINS.map(([, vendor]) => vendor).sort();
  assert.deepEqual(result.ats.map((a) => a.vendor).sort(), expected);
});

test('links recognises every registry host', () => {
  for (const domain of RECRUITMENT_HOSTS) {
    const out = extractJobLinks('https://acme.pl/kariera', [
      { href: `https://jobs.${domain}/offer/1`, text: 'Python Developer' },
    ]);
    assert.equal(out.length, 1, domain);
  }
});
