import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeBoards, boardFromAts, boardHandlers } from './portals.mjs';

const base = `# comment kept
title_filter:
  positive: ["Python"]

tracked_companies:
  - name: Dolby
    careers_url: https://careers.dolby.com
    provider: successfactors
    enabled: true

job_boards:
  - name: X
`;
const A = { name: 'Acme "AI": Sp. z o.o.', careers_url: 'https://acme.traffit.com/career', provider: 'traffit' };

test('adds new boards at the top of tracked_companies and keeps everything else', () => {
  const r = mergeBoards(base, [A]);
  assert.equal(r.added, 1);
  assert.equal(r.text, base.replace('tracked_companies:\n', `tracked_companies:\n  - name: ${JSON.stringify(A.name)}\n    careers_url: "https://acme.traffit.com/career"\n    provider: traffit\n    enabled: true\n\n`));
});

test('is idempotent and skips known urls regardless of case and trailing slash', () => {
  const once = mergeBoards(base, [A]).text;
  assert.deepEqual(mergeBoards(once, [A, { name: 'd', careers_url: 'https://CAREERS.dolby.com/' }]), { text: once, added: 0 });
  assert.equal(mergeBoards(base, [A, A]).added, 1);
});

test('a name already used gets a suffix; provider is optional', () => {
  const r = mergeBoards(base, [{ name: 'dolby', careers_url: 'https://jobs.lever.co/dolby' }]);
  assert.match(r.text, /- name: "dolby \(2\)"\n    careers_url: "https:\/\/jobs\.lever\.co\/dolby"\n    enabled: true/);
});

test('refuses entries that could inject YAML or are not https', () => {
  for (const bad of [{ name: 'a\n  - name: b' }, { careers_url: 'http://x.pl' }, { careers_url: 'https://x.pl/a b' }, { careers_url: 'https://x.pl/"' }, { provider: 'x\ny' }, { provider: '../x' }, { name: '' }]) {
    assert.throws(() => mergeBoards(base, [{ ...A, ...bad }]), /board/i, JSON.stringify(bad));
  }
});

test('needs a tracked_companies section', () => assert.throws(() => mergeBoards('a: 1\n', [A]), /tracked_companies/));

test('turns detected ATS links into scannable board urls', () => {
  const cases = [
    ['traffit', 'https://iteo.traffit.com/public/an/abc?x=1', 'https://iteo.traffit.com/career'],
    ['recruitee', 'https://addepto.recruitee.com/o/send-cv', 'https://addepto.recruitee.com'],
    ['teamtailor', 'https://www.teamtailor.com/?utm_campaign=poweredby&amp;utm_content=jobs.opera.com&amp;utm_medium=referral', 'https://jobs.opera.com'],
    ['teamtailor', 'https://centra.teamtailor.com/', 'https://centra.teamtailor.com'],
    ['peopleforce', 'https://univio.peopleforce.io/careers/v/1-x/a/new', 'https://univio.peopleforce.io/careers'],
    ['erecruiter', 'https://skk.erecruiter.pl/Offer.aspx?oid=1&amp;cfg=3782050095BE4B1BBD0D9BB6141B5191', 'https://skk.erecruiter.pl/Code.ashx?cfg=3782050095be4b1bbd0d9bb6141b5191'],
    ['erecruiter', 'https://system.erecruiter.pl/Offer.aspx?oid=1&amp;cfg=3782050095BE4B1BBD0D9BB6141B5191', 'https://system.erecruiter.pl/Code.ashx?cfg=3782050095be4b1bbd0d9bb6141b5191'],
    ['erecruiter', 'https://form.erecruiter.pl/Code.ashx?cfg=3782050095BE4B1BBD0D9BB6141B5191', 'https://form.erecruiter.pl/Code.ashx?cfg=3782050095be4b1bbd0d9bb6141b5191'],
    ['workday', 'https://accenture.wd103.myworkdayjobs.com/AccentureCareers/userHome', 'https://accenture.wd103.myworkdayjobs.com/AccentureCareers'],
    ['workday', 'https://i.wd10.myworkdayjobs.com/en-US/Site/job/1', 'https://i.wd10.myworkdayjobs.com/Site'],
    ['greenhouse', 'https://boards.greenhouse.io/embed/job_board/js?for=acme', 'https://job-boards.greenhouse.io/acme'],
    ['lever', 'https://jobs.lever.co/airslate/123/apply', 'https://jobs.lever.co/airslate'],
    ['ashby', 'https://jobs.ashbyhq.com/upside/embed', 'https://jobs.ashbyhq.com/upside'],
    ['workable', 'https://apply.workable.com/netguru/', 'https://apply.workable.com/netguru'],
    ['smartrecruiters', 'https://careers.smartrecruiters.com/BoschGroup/poland', 'https://careers.smartrecruiters.com/BoschGroup'],
    ['personio', 'https://cdq-ag.jobs.personio.de/job/2855512', 'https://cdq-ag.jobs.personio.de'],
    ['breezy', 'https://proexe-eu.breezy.hr/', 'https://proexe-eu.breezy.hr'],
  ];
  for (const [vendor, from, to] of cases) assert.equal(boardFromAts(vendor, from), to, from);
});

test('returns null for generic hosts, forms without a board and junk', () => {
  for (const [vendor, url] of [['recruitee', 'https://recruitee.com/'], ['teamtailor', 'https://app.teamtailor.com/companies/x'], ['erecruiter', 'https://form.erecruiter.pl/form/abc'],
    ['erecruiter', 'https://skk.erecruiter.pl.evil.com/Offer.aspx?cfg=3782050095BE4B1BBD0D9BB6141B5191'],
    ['erecruiter', 'https://erecruiter.pl.evil.com/Offer.aspx?cfg=3782050095BE4B1BBD0D9BB6141B5191'],
    ['erecruiter', 'https://evil.com/Offer.aspx?cfg=3782050095BE4B1BBD0D9BB6141B5191'],
    ['erecruiter', 'https://a.b.erecruiter.pl/Offer.aspx?cfg=3782050095BE4B1BBD0D9BB6141B5191'],
    ['erecruiter', 'https://erecruiter.pl/Offer.aspx?cfg=3782050095BE4B1BBD0D9BB6141B5191'],
    ['greenhouse', 'https://boards.greenhouse.io/embed/job_board'], ['traffit', 'https://evil.com/'], ['lever', 'not a url'], ['recruitify', 'https://a.recruitify.ai/jobs']]) {
    assert.equal(boardFromAts(vendor, url), null, url);
  }
});

test('every known vendor maps to a handler and still resolves', () => {
  const samples = {
    traffit: 'https://iteo.traffit.com/public/an/abc',
    recruitee: 'https://addepto.recruitee.com/o/send-cv',
    teamtailor: 'https://centra.teamtailor.com/',
    peopleforce: 'https://univio.peopleforce.io/careers/v/1-x/a/new',
    erecruiter: 'https://skk.erecruiter.pl/Offer.aspx?cfg=3782050095BE4B1BBD0D9BB6141B5191',
    workday: 'https://accenture.wd103.myworkdayjobs.com/AccentureCareers/userHome',
    greenhouse: 'https://boards.greenhouse.io/embed/job_board/js?for=acme',
    lever: 'https://jobs.lever.co/airslate/123/apply',
    ashby: 'https://jobs.ashbyhq.com/upside/embed',
    workable: 'https://apply.workable.com/netguru/',
    smartrecruiters: 'https://careers.smartrecruiters.com/BoschGroup/poland',
    personio: 'https://cdq-ag.jobs.personio.de/job/2855512',
    breezy: 'https://proexe-eu.breezy.hr/',
  };
  assert.deepEqual(Object.keys(boardHandlers).sort(), Object.keys(samples).sort());
  for (const vendor of Object.keys(boardHandlers)) {
    assert.equal(typeof boardHandlers[vendor], 'function', vendor);
    assert.equal(typeof boardFromAts(vendor, samples[vendor]), 'string', vendor);
  }
});

test('an unknown vendor returns null', () => {
  assert.equal(boardHandlers.recruitify, undefined);
  assert.equal(boardFromAts('recruitify', 'https://a.recruitify.ai/jobs'), null);
});

test('the shipped board list merges cleanly', () => {
  const boards = JSON.parse(readFileSync(new URL('../data/boards-pl.json', import.meta.url)));
  assert.ok(boards.length > 100);
  assert.ok(mergeBoards(base, boards).added > 100);
});

test('the eRecruiter widget script link is a board too', () => {
  const cfg = '4fb5970042de4ddbac15fcc5518bae46';
  assert.equal(boardFromAts('erecruiter', `https://skk.erecruiter.pl/Code.ashx?cfg=${cfg}`), `https://skk.erecruiter.pl/Code.ashx?cfg=${cfg}`);
});
