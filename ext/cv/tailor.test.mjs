import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyTailoring, TEMPLATE } from './tailor.mjs';

const tex = readFileSync(new URL('../fixtures/resume.sample.tex', import.meta.url), 'utf8');
const has = (s, part) => assert.ok(s.includes(part), `missing: ${part}`);

test('empty spec leaves the file byte-identical', () => assert.equal(applyTailoring(tex, {}), tex));

test('bullets are numbered in document order and only the target changes', () => {
  const out = applyTailoring(tex, { bullets: { 'item-1': 'Wrote **102 tests** for R&D, 100% of_it #1 $5 {x}' } });
  assert.equal(out, tex.replace('\\item Wrote tests.', '\\item Wrote \\textbf{102 tests} for R\\&D, 100\\% of\\_it \\#1 \\$5 \\{x\\}'));
});

test('backslash, tilde and caret cannot inject LaTeX', () => {
  const out = applyTailoring(tex, { bullets: { 'item-0': '\\input{/etc/passwd} ~ ^' } });
  has(out, '\\item \\textbackslash{}input\\{/etc/passwd\\} \\textasciitilde{} \\textasciicircum{}');
});

test('profile body is replaced, comments and other sections stay', () => {
  const out = applyTailoring(tex, { profile: 'New **profile**.' });
  has(out, '\\section{Profile}\nNew \\textbf{profile}.\n');
  assert.ok(!out.includes('Developer with experience'));
  has(out, '% \\textbf{Hidden availability note.}');
  has(out, '\\item Built \\textbf{chatbots}.');
});

test('skills are replaced per category, line breaks kept', () => {
  const out = applyTailoring(tex, { skills: { Programming: 'SQL, Python' } });
  has(out, '\\textbf{Programming:}\nSQL, Python\\\\\n\\textbf{Tools:}\nGit, Docker\n');
});

test('projects are selected and reordered; later sections stay', () => {
  const out = applyTailoring(tex, { projects: ['Gamma Study', 'Alpha'] });
  assert.ok(out.indexOf('Gamma bullet') < out.indexOf('Alpha bullet'));
  assert.ok(!out.includes('Beta bullet'));
  has(out, '\\section{Languages}\nEnglish\n\\end{document}');
});

test('a project name matches by prefix before ---', () => {
  const out = applyTailoring(tex, { projects: ['Beta'] });
  has(out, 'Beta bullet');
  assert.ok(!out.includes('Alpha bullet'));
});

test('bullet ids refer to the source file even when projects move', () => {
  const out = applyTailoring(tex, { projects: ['Beta', 'Alpha'], bullets: { 'item-2': 'Changed alpha.' } });
  has(out, '\\item Changed alpha.');
  has(out, '\\item Beta bullet.');
});

test('unknown ids, categories and projects are errors', () => {
  assert.throws(() => applyTailoring(tex, { bullets: { 'item-99': 'x' } }), /item-99/);
  assert.throws(() => applyTailoring(tex, { skills: { Nope: 'x' } }), /Nope/);
  assert.throws(() => applyTailoring(tex, { projects: ['Nope'] }), /Nope/);
});

test('multi-line bullets are replaced whole', () => {
  const multi = tex.replace('\\item Wrote tests.', '\\item Wrote\n          many tests.');
  const out = applyTailoring(multi, { bullets: { 'item-1': 'Short.' } });
  has(out, '\\item Short.\n\\end{itemize}');
  assert.ok(!out.includes('many tests'));
});

test('a project from outside the template can be added with the same macro', () => {
  const extra = { name: 'Delta & Co', stack: 'C#', url: 'https://example.com/d_1', bullets: ['Made **it** 100% faster.'] };
  const out = applyTailoring(tex, { projects: [extra, 'Alpha'] });
  has(out, '\\project\n    {Delta \\& Co}\n    {C\\#}\n    {https://example.com/d_1}\n\\begin{itemize}\n    \\item Made \\textbf{it} 100\\% faster.\n\\end{itemize}');
  assert.ok(out.indexOf('Delta') < out.indexOf('Alpha bullet'));
  assert.ok(!out.includes('Beta bullet'));
});

test('an added project needs name, an https url without TeX characters, and bullets', () => {
  const ok = { name: 'D', stack: 'x', url: 'https://example.com/', bullets: ['b'] };
  for (const bad of [{ name: '' }, { url: 'javascript:1' }, { url: 'https://x.pl/}\\input{y' }, { bullets: [] }]) {
    assert.throws(() => applyTailoring(tex, { projects: [{ ...ok, ...bad }] }), /project/i, JSON.stringify(bad));
  }
});

test('TEMPLATE exposes the default section names and separator', () => {
  assert.deepEqual(TEMPLATE, {
    profile: 'Profile',
    skills: 'Technical Skills',
    projects: 'Selected Projects',
    separator: '\\vspace{2pt}',
  });
});

test('a resume with renamed sections is tailored when options.template is given', () => {
  const renamed = tex
    .replace('\\section{Profile}', '\\section{About}')
    .replace('\\section{Technical Skills}', '\\section{Skills}')
    .replace('\\section{Selected Projects}', '\\section{Work}');
  const out = applyTailoring(
    renamed,
    { profile: 'Renamed **profile**.', skills: { Programming: 'Rust' }, projects: ['Gamma Study', 'Alpha'] },
    { template: { profile: 'About', skills: 'Skills', projects: 'Work', separator: '\\vspace{4pt}' } }
  );
  has(out, '\\section{About}\nRenamed \\textbf{profile}.\n');
  has(out, '\\textbf{Programming:}\nRust\\\\');
  assert.ok(out.indexOf('Gamma bullet') < out.indexOf('Alpha bullet'));
  assert.ok(!out.includes('Beta bullet'));
  has(out, '\\vspace{4pt}');
  assert.ok(!out.includes('\\vspace{2pt}'));
});

test('the default template is unchanged without options.template', () => {
  const out = applyTailoring(tex, { profile: 'Plain.', projects: ['Gamma Study', 'Alpha'] });
  has(out, '\\section{Profile}\nPlain.\n');
  has(out, '\\vspace{2pt}');
  assert.ok(!out.includes('\\vspace{4pt}'));
});

test('a skill value spanning several lines is replaced whole', () => {
  const multi = tex.replace('Python, SQL\\\\', 'Python,\nSQL,\nLua\\\\');
  const out = applyTailoring(multi, { skills: { Programming: 'Go', Tools: 'Make' } });
  has(out, '\\textbf{Programming:}\nGo\\\\\n\\textbf{Tools:}\nMake\n\n%----------PROJECTS');
});
