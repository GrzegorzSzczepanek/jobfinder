import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, statSync, symlinkSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { saveUpload, saveCvMarkdown, MAX_SIZE } from './files.mjs';

const root = () => mkdtempSync(join(tmpdir(), 'onb-'));
const pdf = Buffer.from('%PDF-1.7 x');
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const docx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14]);
const text = Buffer.from('plain text');

test('saves into documents/<kind> with a safe name, private, and returns the relative path', () => {
  const r = root();
  const p = saveUpload(r, { kind: 'cv', name: 'Moje CV (final) Łódź.pdf', data: pdf });
  assert.equal(p, 'documents/cv/Moje-CV-final-Lodz.pdf');
  assert.deepEqual(readFileSync(join(r, p)), pdf);
  assert.equal(statSync(join(r, p)).mode & 0o777, 0o600);
  for (const kind of ['linkedin', 'diplomas', 'references']) assert.ok(saveUpload(r, { kind, name: 'a.pdf', data: pdf }).startsWith(`documents/${kind}/`));
});

test('never overwrites: a second file gets a suffix', () => {
  const r = root();
  saveUpload(r, { kind: 'cv', name: 'a.pdf', data: pdf });
  assert.equal(saveUpload(r, { kind: 'cv', name: 'a.pdf', data: Buffer.from('%PDF-2') }), 'documents/cv/a-2.pdf');
});

test('path traversal in names is neutralised', () => {
  const r = root();
  for (const name of ['../../x.pdf', '..\\..\\x.pdf', '/etc/x.pdf', '.hidden.pdf']) {
    assert.match(saveUpload(r, { kind: 'cv', name, data: pdf }), /^documents\/cv\/[A-Za-z0-9][A-Za-z0-9_-]*\.pdf$/, name);
  }
});

test('latex goes to resume.tex and refuses to replace an existing one', () => {
  const r = root();
  assert.equal(saveUpload(r, { kind: 'latex', name: 'whatever.tex', data: Buffer.from('\\documentclass{article}') }), 'resume.tex');
  assert.throws(() => saveUpload(r, { kind: 'latex', name: 'b.tex', data: Buffer.from('x') }), /exists/);
});

test('rejects unknown kinds, types, fake pdfs, empty and oversized files', () => {
  const r = root();
  const bad = [
    { kind: 'other', name: 'a.pdf', data: pdf }, { kind: '__proto__', name: 'a.pdf', data: pdf },
    { kind: 'cv', name: 'a.exe', data: pdf }, { kind: 'cv', name: 'a', data: pdf }, { kind: 'cv', name: 'a.pdf', data: Buffer.from('MZ') },
    { kind: 'cv', name: 'a.pdf', data: Buffer.alloc(0) }, { kind: 'cv', name: 'a.txt', data: Buffer.alloc(10 * 1024 * 1024 + 1, 97) },
    { kind: 'latex', name: 'a.pdf', data: pdf }, { kind: 'cv', name: 5, data: pdf }, { kind: 'cv', name: 'a.pdf', data: 'string' },
  ];
  for (const upload of bad) assert.throws(() => saveUpload(r, upload), Error, `${upload.kind} ${upload.name}`);
  assert.ok(saveUpload(r, { kind: 'cv', name: 'a.md', data: text }));
  assert.ok(saveUpload(r, { kind: 'cv', name: 'a.txt', data: text }));
  assert.ok(saveUpload(r, { kind: 'cv', name: 'a.docx', data: docx }));
});

test('accepts valid png, jpg/jpeg, docx and utf-8 text files', () => {
  const r = root();
  assert.ok(saveUpload(r, { kind: 'cv', name: 'photo.png', data: png }));
  assert.ok(saveUpload(r, { kind: 'cv', name: 'photo.jpg', data: jpg }));
  assert.ok(saveUpload(r, { kind: 'cv', name: 'photo.jpeg', data: jpg }));
  assert.ok(saveUpload(r, { kind: 'cv', name: 'doc.docx', data: docx }));
  assert.ok(saveUpload(r, { kind: 'cv', name: 'note.txt', data: Buffer.from('Zażółć gęślą jaźń') }));
  assert.ok(saveUpload(r, { kind: 'cv', name: 'note.md', data: Buffer.from('# Nagłówek') }));
});

test('rejects fake png, jpg, jpeg, docx, txt and md content', () => {
  const r = root();
  const bad = [
    { kind: 'cv', name: 'a.png', data: Buffer.from('not a png') },
    { kind: 'cv', name: 'a.jpg', data: Buffer.from('not a jpg') },
    { kind: 'cv', name: 'a.jpeg', data: Buffer.from('not a jpeg') },
    { kind: 'cv', name: 'a.docx', data: Buffer.from('not a zip') },
    { kind: 'cv', name: 'a.txt', data: Buffer.from([0x61, 0x00, 0x62]) },
    { kind: 'cv', name: 'a.md', data: Buffer.from([0xff, 0xfe, 0xfd]) },
  ];
  for (const upload of bad) {
    assert.throws(() => saveUpload(r, upload), /Invalid file content/, `${upload.name}`);
  }
});

test('exports MAX_SIZE as the 10MB cap', () => {
  assert.equal(MAX_SIZE, 10 * 1024 * 1024);
});

test('refuses to write through a symlinked folder', () => {
  const r = root();
  const outside = root();
  mkdirSync(join(r, 'documents'));
  symlinkSync(outside, join(r, 'documents', 'cv'));
  assert.throws(() => saveUpload(r, { kind: 'cv', name: 'a.pdf', data: pdf }), /symlink/);
  assert.ok(!existsSync(join(outside, 'a.pdf')));
});

test('symlink refusal message does not leak the directory path', () => {
  const r = root();
  const outside = root();
  mkdirSync(join(r, 'documents'));
  symlinkSync(outside, join(r, 'documents', 'cv'));
  let message;
  try {
    saveUpload(r, { kind: 'cv', name: 'a.pdf', data: pdf });
  } catch (e) {
    message = e.message;
  }
  assert.ok(message, 'expected the upload to be refused');
  assert.ok(!message.includes(r), `message contains the root path: ${message}`);
  assert.ok(!message.includes(sep), `message contains a path separator: ${message}`);
});

test('saveCvMarkdown writes cv.md once and never overwrites it', () => {
  const r = root();
  assert.equal(saveCvMarkdown(r, '# CV\r\ntext'), true);
  assert.equal(readFileSync(join(r, 'cv.md'), 'utf8'), '# CV\ntext\n');
  assert.equal(saveCvMarkdown(r, 'new'), false);
  writeFileSync(join(r, 'x'), '');
  assert.throws(() => saveCvMarkdown(root(), '   '), /CV/);
});
