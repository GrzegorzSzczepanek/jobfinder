import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findJobs } from './find.mjs';

const site = (pages) => {
  const asked = [];
  return { asked, fetchText: async (url) => { asked.push(url); if (url in pages) return pages[url]; throw new Error('HTTP 404'); } };
};
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
const job = (title, extra = {}) => ({ '@type': 'JobPosting', title, ...extra });

test('follows careers links and reads JSON-LD JobPosting, including @graph and arrays', async () => {
  const net = site({
    'https://acme.pl/': '<a href="/o-nas">O nas</a><a href="/kariera">Kariera</a>',
    'https://acme.pl/kariera': ld({ '@graph': [job('Python Dev', { url: '/kariera/py', jobLocation: { address: { addressLocality: 'Wrocław', addressCountry: 'PL' } } })] })
      + ld([job('AI Intern', { jobLocationType: 'TELECOMMUTE' })]) + '<script type="application/ld+json">{broken</script>',
  });
  const r = await findJobs('https://acme.pl/', net);
  assert.deepEqual(r.careersUrls, ['https://acme.pl/kariera']);
  assert.deepEqual(r.jobs, [
    { title: 'Python Dev', url: 'https://acme.pl/kariera/py', location: 'Wrocław, PL', company: '' },
    { title: 'AI Intern', url: 'https://acme.pl/kariera', location: 'Remote', company: '' },
  ]);
  assert.ok(!net.asked.includes('https://acme.pl/o-nas'));
});

test('reports ATS boards linked or embedded anywhere on visited pages, once each', async () => {
  const net = site({
    'https://acme.pl/': '<a href="https://career.acme.pl/">Dołącz do nas</a>',
    'https://career.acme.pl/': '<a href="https://acme.traffit.com/public/an/1">a</a><a href="https://acme.traffit.com/public/an/2">b</a>'
      + '<iframe src="https://form.erecruiter.pl/form/abc"></iframe><a href="https://jobs.lever.co/acme/123">c</a><a href="https://nottraffit.com/x">d</a>',
  });
  const r = await findJobs('https://acme.pl/', net);
  assert.deepEqual(r.ats.map((a) => a.vendor).sort(), ['erecruiter', 'lever', 'traffit']);
  assert.equal(r.ats.find((a) => a.vendor === 'traffit').url, 'https://acme.traffit.com/public/an/1');
});

test('tries common paths when the homepage has no careers link', async () => {
  const net = site({ 'https://acme.pl/': '<p>hi</p>', 'https://acme.pl/careers': ld(job('ML Engineer')) });
  const r = await findJobs('https://acme.pl/', net);
  assert.deepEqual(r.careersUrls, ['https://acme.pl/careers']);
  assert.equal(r.jobs[0].title, 'ML Engineer');
});

test('visits at most 6 pages, never other domains, private hosts or non-http links', async () => {
  const links = Array.from({ length: 20 }, (_, i) => `<a href="/careers/${i}">Careers ${i}</a>`).join('')
    + '<a href="https://other.com/careers">x</a><a href="http://127.0.0.1/careers">y</a><a href="mailto:jobs@acme.pl">jobs</a><a href="file:///etc/jobs">z</a>';
  const net = site({ 'https://acme.pl/': links });
  await findJobs('https://acme.pl/', net);
  assert.ok(net.asked.length <= 6, String(net.asked.length));
  assert.ok(net.asked.every((u) => new URL(u).hostname === 'acme.pl'), net.asked.join(' '));
});

test('refuses unsafe start URLs', async () => {
  for (const u of ['file:///etc/passwd', 'http://localhost/', 'http://127.0.0.1/', 'http://192.168.0.1/', 'http://10.0.0.1/', 'http://[::1]/']) {
    await assert.rejects(findJobs(u, site({})), /unsafe/i, u);
  }
});

test('an unreachable homepage is an error', async () => {
  await assert.rejects(findJobs('https://down.pl/', site({})), /404/);
});

test('a www start host may lead to sibling subdomains of the same site', async () => {
  const net = site({ 'https://www.acme.pl/': '<a href="https://career.acme.pl/">Kariera</a>', 'https://career.acme.pl/': ld(job('Dev')) });
  assert.equal((await findJobs('https://www.acme.pl/', net)).jobs.length, 1);
});

test('a trailing dot does not bypass the localhost refusal', async () => {
  await assert.rejects(findJobs('http://localhost./', site({})), /unsafe/i);
});
