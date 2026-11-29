import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAnswers, tunePortals } from './answers.mjs';

const form = {
  full_name: ' Jan Kowalski ', email: 'jan@example.com', phone: '', city: 'Wrocław', country: 'Poland', linkedin: '', github: 'github.com/jk',
  years_of_experience: '1.5', roles: 'Python Developer\nAI Engineer, AI Engineer', levels: ['intern', 'junior', 'mid'],
  keywords: 'Python, LLM', excluded: 'PHP', cities: 'Wrocław, Kraków', remote: true, salary: '', about: 'Lubię automatyzować.',
};

test('builds answers in the shape onboard-write expects', () => {
  const a = buildAnswers(form);
  assert.deepEqual(a.candidate, { full_name: 'Jan Kowalski', email: 'jan@example.com', location: 'Wrocław, Poland', phone: '', linkedin: '', github: 'github.com/jk', years_of_experience: 1.5 });
  assert.deepEqual(a.target_roles, ['Python Developer', 'AI Engineer']);
  assert.deepEqual(a.compensation, { target_range: 'negotiable', currency: 'PLN' });
  assert.deepEqual(a.location, { country: 'Poland', city: 'Wrocław', timezone: 'Europe/Warsaw', authorized_in: ['Poland', 'European Union'], needs_sponsorship: false });
  assert.equal(a.spend_tier, 'standard');
  assert.deepEqual(a.archetypes, [{ name: 'Python Developer', level: 'intern/junior/mid', fit: 'primary' }, { name: 'AI Engineer', level: 'intern/junior/mid', fit: 'primary' }]);
  assert.deepEqual(a.narrative, { headline: 'Python Developer', exit_story: 'Lubię automatyzować.' });
  assert.deepEqual(a.portals.positive, ['Python Developer', 'AI Engineer', 'Python', 'LLM']);
  assert.deepEqual(a.portals.countries, []);
  assert.deepEqual(a.portals.cities, ['Wrocław', 'Kraków']);
  assert.deepEqual(a.portals.experience_filter, { stretch_years: 1 });
});

test('levels that were not picked are excluded from titles', () => {
  const neg = buildAnswers(form).portals.negative;
  assert.ok(neg.includes('PHP') && neg.includes('word:Senior') && neg.includes('word:Lead') && neg.includes('Starszy'));
  assert.ok(!neg.includes('Junior'));
  const senior = buildAnswers({ ...form, levels: ['senior'] }).portals.negative;
  assert.ok(!senior.includes('word:Senior') && senior.includes('Junior') && senior.includes('word:Intern'));
});

test('optional fields: no experience, salary given', () => {
  const a = buildAnswers({ ...form, years_of_experience: '', salary: '8000-10000', keywords: '' });
  assert.ok(!('years_of_experience' in a.candidate));
  assert.ok(!('experience_filter' in a.portals));
  assert.equal(a.compensation.target_range, '8000-10000');
});

test('timezone and currency default when absent or blank', () => {
  assert.equal(buildAnswers(form).location.timezone, 'Europe/Warsaw');
  assert.equal(buildAnswers(form).compensation.currency, 'PLN');
  const blank = buildAnswers({ ...form, timezone: '', currency: '   ' });
  assert.equal(blank.location.timezone, 'Europe/Warsaw');
  assert.equal(blank.compensation.currency, 'PLN');
});

test('timezone and currency overrides are used when provided', () => {
  const a = buildAnswers({ ...form, timezone: 'Europe/Berlin', currency: 'EUR' });
  assert.equal(a.location.timezone, 'Europe/Berlin');
  assert.equal(a.compensation.currency, 'EUR');
  assert.throws(() => buildAnswers({ ...form, timezone: 'x'.repeat(41) }), /timezone/);
  assert.throws(() => buildAnswers({ ...form, currency: 'x'.repeat(41) }), /currency/);
});

test('validation names the bad field', () => {
  for (const [field, value] of [['full_name', ' '], ['email', 'nope'], ['city', ''], ['country', ''], ['roles', ' , '], ['levels', []], ['levels', ['boss']], ['years_of_experience', '-1'], ['years_of_experience', 'abc']]) {
    assert.throws(() => buildAnswers({ ...form, [field]: value }), new RegExp(field), `${field}=${value}`);
  }
  assert.throws(() => buildAnswers({ ...form, about: 'x'.repeat(5001) }), /about/);
  assert.throws(() => buildAnswers({ ...form, full_name: 'a\nb: c' }), /full_name/);
  assert.throws(() => buildAnswers(null), /full_name/);
});

const portals = `title_filter:
  positive:
    - "Python"
  negative:
    - "Junior"
    - "word:Intern"
    - "word:Interns"
    - "Internship"
    - "PHP"
  seniority_boost:
    - "Senior"

location_filter:
  allow:
    - "Wrocław"

max_posting_age_days: 45
`;

test('tunePortals sets the location policy and keeps the rest', () => {
  const out = tunePortals(portals, { cities: ['Wrocław'], remote: true, levels: ['junior', 'intern'] });
  assert.match(out, /location_filter:\n  always_allow:\n    - "Wrocław"\n  allow:\n    - "Wrocław"\n    - "Remote"\n    - "Zdalnie"\n    - "Zdalna"\n\nmax_posting_age_days: 45\n/);
  assert.ok(!/- "Junior"|Intern/.test(out.split('seniority_boost')[0]));
  assert.match(out, /- "PHP"/);
});

test('tunePortals keeps level negatives that were not picked and omits remote', () => {
  const out = tunePortals(portals, { cities: ['A "b"'], remote: false, levels: ['mid'] });
  assert.match(out, /- "Junior"/);
  assert.ok(!out.includes('Zdalnie'));
  assert.ok(out.includes(`- ${JSON.stringify('A "b"')}`));
});

test('tunePortals with no cities and remote off removes the location restriction', () => {
  assert.match(tunePortals(portals, { cities: [], remote: false, levels: [] }), /location_filter:\n  allow: \[\]\n\nmax_posting/);
  assert.throws(() => tunePortals('a: 1\n', { cities: [], remote: true, levels: [] }), /location_filter/);
});
