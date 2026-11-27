import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractJobLinks } from './links.mjs';

const page = 'https://acme.pl/kariera';
const L = (href, text) => ({ href, text });
const titles = (links) => extractJobLinks(page, links).map((j) => j.title);

test('keeps links whose text names a role, as absolute urls', () => {
  assert.deepEqual(extractJobLinks(page, [L('/kariera/python-developer', 'Python Developer'), L('https://acme.pl/oferty/12', '  Młodszy  Programista\n AI ')]), [
    { title: 'Python Developer', url: 'https://acme.pl/kariera/python-developer' },
    { title: 'Młodszy Programista AI', url: 'https://acme.pl/oferty/12' },
  ]);
});

test('recognises Polish and English role words', () => {
  for (const t of ['Junior Data Scientist', 'Machine Learning Engineer', 'Staż w dziale IT', 'Praktykant / Praktykantka QA', 'Analityk danych', 'Inżynier DevOps', 'Specjalista ds. automatyzacji', 'Software Engineering Intern', 'Tester oprogramowania', 'UX Designer']) {
    assert.equal(titles([L('/o/1', t)]).length, 1, t);
  }
});

test('ignores navigation, marketing and service pages', () => {
  for (const [href, text] of [['/kariera', 'Kariera'], ['/o-nas', 'O nas'], ['/uslugi/ai', 'AI Development Services'], ['/services/developers', 'Hire Python Developers'],
    ['/blog/jak-zostac-programista', 'Jak zostać programistą? Poradnik'], ['/case-study/x', 'How our engineers built it'], ['/kontakt', 'Kontakt'], ['/x', 'Developer'], ['/y', 'Zobacz więcej'],
    ['/z', 'We are looking for a developer who loves coffee and wants to change the world with us every single day of the week']]) {
    assert.deepEqual(titles([L(href, text)]), [], text);
  }
});

test('only same-site or known recruitment hosts, http(s) only', () => {
  assert.deepEqual(titles([
    L('https://career.acme.pl/j/1', 'Java Developer'), L('https://acme.traffit.com/public/an/1', 'Data Engineer'),
    L('https://other.com/j/2', 'PHP Developer'), L('javascript:void(0)', 'QA Engineer'), L('mailto:a@acme.pl', 'ML Engineer'), L('http://[bad', 'AI Engineer'),
  ]), ['Java Developer', 'Data Engineer']);
});

test('deduplicates by url without fragment and survives junk', () => {
  assert.equal(titles([L('/j/1', 'Python Developer'), L('/j/1#apply', 'Python Developer'), null, {}, L('', 'AI Engineer')]).length, 1);
});
