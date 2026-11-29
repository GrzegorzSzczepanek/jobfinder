import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import erecruiter from './erecruiter.mjs';

const CFG = '3782050095be4b1bbd0d9bb6141b5191';
const fixture = readFileSync(new URL('../fixtures/erecruiter-page1.txt', import.meta.url), 'utf8');
const entry = { name: 'Credit Agricole', careers_url: `https://skk.erecruiter.pl/Code.ashx?cfg=${CFG.toUpperCase()}` };
const API = `https://skk.erecruiter.pl/GetHtml.ashx?cfg=${CFG}`;
const row = (oid, title, city) => `<tr jobOfferId='1' offerId='${oid}' class='x' externalJobOfferId='2' externalJobOfferRegionId='3' comId='4' skkResult='offer' ><td class='skk_positionName'>${title}</td><td>Dept</td><td>region</td><td>${city}</td></tr>`;
const footer = (pages, pn) => `<tr tp='${pages}' tr='9' pn='${pn}' ps='15' style='display:none;'></tr>`;
const jsonp = (htm) => `cb(${JSON.stringify({ htm })})\r\n`;
const site = (bodies) => {
  const asked = [];
  return { asked, fetchText: async (url, opts) => { asked.push([url, opts.redirect]); return bodies[Math.min(asked.length, bodies.length) - 1]; } };
};

test('detects only https skk.erecruiter.pl widget links with a 32-hex cfg', () => {
  assert.equal(erecruiter.id, 'erecruiter');
  assert.equal(erecruiter.detect(entry).url, `${API}&filters=all&grid=all&jsoncallback=cb`);
  for (const careers_url of ['https://skk.erecruiter.pl/Code.ashx', `https://skk.erecruiter.pl/Code.ashx?cfg=zz`, `http://skk.erecruiter.pl/Code.ashx?cfg=${CFG}`,
    `https://evil.com/Code.ashx?cfg=${CFG}`, `https://form.erecruiter.pl/form/${CFG}`, `https://skk.erecruiter.pl/Code.ashx?cfg=${CFG}%26x`, 1, undefined]) {
    assert.equal(erecruiter.detect({ name: 'x', careers_url }), null, String(careers_url));
  }
});

test('accepts any single-label erecruiter.pl tenant and derives its origin', () => {
  const systemEntry = { name: 'System', careers_url: `https://system.erecruiter.pl/Code.ashx?cfg=${CFG}` };
  assert.equal(erecruiter.detect(systemEntry).url, `https://system.erecruiter.pl/GetHtml.ashx?cfg=${CFG}&filters=all&grid=all&jsoncallback=cb`);
});

test('rejects look-alike erecruiter hosts and multi-label subdomains', async () => {
  for (const careers_url of [
    `https://skk.erecruiter.pl.evil.com/Code.ashx?cfg=${CFG}`,
    `https://erecruiter.pl.evil.com/Code.ashx?cfg=${CFG}`,
    `https://evil.com/Code.ashx?cfg=${CFG}`,
    `https://a.b.erecruiter.pl/Code.ashx?cfg=${CFG}`,
    `https://erecruiter.pl/Code.ashx?cfg=${CFG}`,
  ]) {
    assert.equal(erecruiter.detect({ name: 'x', careers_url }), null, careers_url);
    await assert.rejects(erecruiter.fetch({ name: 'x', careers_url }, site(['x'])), /erecruiter/, careers_url);
  }
});

test('fetches a non-skk tenant from its own origin', async () => {
  const systemEntry = { name: 'System', careers_url: `https://system.erecruiter.pl/Code.ashx?cfg=${CFG}` };
  const net = site([jsonp(row(7, 'Dev', 'Lublin') + footer(1, 1))]);
  const jobs = await erecruiter.fetch(systemEntry, net);
  assert.equal(net.asked[0][0], `https://system.erecruiter.pl/GetHtml.ashx?cfg=${CFG}&filters=all&grid=all&jsoncallback=cb`);
  assert.equal(jobs[0].url, `https://system.erecruiter.pl/Offer.aspx?oid=7&cfg=${CFG}&ejoId=2&ejorId=3&comId=4`);
});

test('parses the real first page, then follows the page count from the footer', async () => {
  const net = site([fixture, jsonp(row(900, 'Python Dev', 'Wrocław') + footer(3, 2)), jsonp(row(901, 'ML &amp; AI Engineer (K/M) &#243;', ' Kraków ') + footer(3, 3))]);
  const jobs = await erecruiter.fetch(entry, net);
  assert.deepEqual(net.asked, [
    [`${API}&filters=all&grid=all&jsoncallback=cb`, 'error'],
    [`${API}&grid=rows&pn=2&jsoncallback=cb`, 'error'],
    [`${API}&grid=rows&pn=3&jsoncallback=cb`, 'error'],
  ]);
  assert.equal(jobs.length, 5);
  assert.deepEqual(jobs[0], {
    title: 'Doradczyni / Doradca Klienta', company: 'Credit Agricole', location: 'Wrocław',
    url: `https://skk.erecruiter.pl/Offer.aspx?oid=5044999&cfg=${CFG}&ejoId=603828&ejorId=249020&comId=14015182`,
  });
  assert.equal(jobs[3].location, 'Wrocław');
  assert.equal(jobs[4].title, 'ML & AI Engineer (K/M) ó');
  assert.equal(jobs[4].location, 'Kraków');
});

test('location column is found by its header, not by position', async () => {
  const htm = "<table><thead><tr><th name='skk_col_job_title'>S</th><th name='skk_col_work_place'>M</th></tr></thead><tbody>"
    + "<tr offerId='5' externalJobOfferId='1' externalJobOfferRegionId='2' comId='3'><td>Dev</td><td>Gliwice</td></tr>" + footer(1, 1) + '</tbody></table>';
  const jobs = await erecruiter.fetch(entry, site([jsonp(htm)]));
  assert.equal(jobs[0].location, 'Gliwice');
});

test('stops at max_pages and deduplicates repeated offers', async () => {
  const net = site([jsonp(row(1, 'A', 'X') + footer(999, 1))]);
  const jobs = await erecruiter.fetch({ ...entry, max_pages: 3 }, net);
  assert.equal(net.asked.length, 3);
  assert.equal(jobs.length, 1);
  const capped = site([jsonp(row(1, 'A', 'X') + footer(999, 1))]);
  await erecruiter.fetch(entry, capped);
  assert.equal(capped.asked.length, 20);
});

test('rejects untrusted entries and unreadable responses', async () => {
  await assert.rejects(erecruiter.fetch({ name: 'x', careers_url: 'https://evil.com' }, site(['x'])), /erecruiter/);
  for (const bad of ['<html>error</html>', 'cb({"nohtm":1})', 'cb(alert(1))', '']) {
    await assert.rejects(erecruiter.fetch(entry, site([bad])), /erecruiter/, bad);
  }
});

test('max_pages falls back to 20 for non-positive or non-integer values', async () => {
  for (const max_pages of [0, -1, 'x', 1.5, undefined]) {
    const net = site([jsonp(row(1, 'Dev', 'Lublin') + footer(30, 1)), ...Array.from({ length: 40 }, (_, i) => jsonp(row(100 + i, 'Dev', 'Lublin') + footer(30, i + 2)))]);
    await erecruiter.fetch({ ...entry, max_pages }, net);
    assert.equal(net.asked.length, 20, String(max_pages));
  }
});
