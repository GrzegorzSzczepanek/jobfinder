import { lstatSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export class UploadError extends Error {}

export const MAX_SIZE = 10 * 1024 * 1024;
const MAX_STEM = 80;
const MAX_CV = 200000;

const DOCUMENT_KINDS = new Set(['cv', 'linkedin', 'diplomas', 'references']);
const DOCUMENT_EXTENSIONS = new Set(['pdf', 'md', 'txt', 'docx', 'png', 'jpg', 'jpeg']);

const POLISH = {
  ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z',
  Ą: 'A', Ć: 'C', Ę: 'E', Ł: 'L', Ń: 'N', Ó: 'O', Ś: 'S', Ź: 'Z', Ż: 'Z',
};

function transliterate(text) {
  return text
    .replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (c) => POLISH[c])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function safeStem(stem) {
  let out = transliterate(stem)
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');
  out = out.slice(0, MAX_STEM).replace(/-+$/, '');
  return out || 'plik';
}

function splitName(name) {
  const base = name.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot === -1) return { stem: base, ext: '' };
  return { stem: base.slice(0, dot), ext: base.slice(dot + 1).toLowerCase() };
}

function assertNotSymlink(path) {
  let stats;
  try {
    stats = lstatSync(path);
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  if (stats.isSymbolicLink()) throw new UploadError('refusing to write through symlink');
}

function writeUnique(dir, stem, ext, data) {
  let n = 1;
  for (;;) {
    const filename = n === 1 ? `${stem}.${ext}` : `${stem}-${n}.${ext}`;
    try {
      writeFileSync(join(dir, filename), data, { flag: 'wx', mode: 0o600 });
      return filename;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      n++;
    }
  }
}

function validate(kind, name, data) {
  if (typeof kind !== 'string') throw new UploadError('Unknown kind');
  if (typeof name !== 'string') throw new UploadError('Invalid name');
  if (!Buffer.isBuffer(data)) throw new UploadError('Invalid data');
  if (data.length === 0) throw new UploadError('Empty data');
  if (data.length > MAX_SIZE) throw new UploadError('Data too large');
}

function isPdf(data) {
  return data.length >= 5 && data.toString('latin1', 0, 5) === '%PDF-';
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];
const DOCX_MAGIC = [0x50, 0x4b, 0x03, 0x04];

function hasMagic(data, magic) {
  if (data.length < magic.length) return false;
  for (let i = 0; i < magic.length; i++) if (data[i] !== magic[i]) return false;
  return true;
}

function isUtf8Text(data) {
  if (data.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(data);
    return true;
  } catch {
    return false;
  }
}

export function saveUpload(root, { kind, name, data } = {}) {
  validate(kind, name, data);
  const { stem, ext } = splitName(name);

  if (kind === 'latex') {
    if (ext !== 'tex') throw new UploadError('Only .tex files are accepted');
    const target = join(root, 'resume.tex');
    try {
      writeFileSync(target, data, { flag: 'wx', mode: 0o600 });
    } catch (err) {
      if (err.code === 'EEXIST') throw new UploadError('resume.tex already exists');
      throw err;
    }
    return 'resume.tex';
  }

  if (!DOCUMENT_KINDS.has(kind)) throw new UploadError('Unknown kind');
  if (!DOCUMENT_EXTENSIONS.has(ext)) throw new UploadError('Unsupported file type');
  if (ext === 'pdf' && !isPdf(data)) throw new UploadError('Invalid PDF');
  if (ext === 'png' && !hasMagic(data, PNG_MAGIC)) throw new UploadError('Invalid file content');
  if ((ext === 'jpg' || ext === 'jpeg') && !hasMagic(data, JPEG_MAGIC)) throw new UploadError('Invalid file content');
  if (ext === 'docx' && !hasMagic(data, DOCX_MAGIC)) throw new UploadError('Invalid file content');
  if ((ext === 'txt' || ext === 'md') && !isUtf8Text(data)) throw new UploadError('Invalid file content');

  const documents = join(root, 'documents');
  const dir = join(documents, kind);
  assertNotSymlink(documents);
  assertNotSymlink(dir);
  mkdirSync(dir, { recursive: true, mode: 0o700 });

  const filename = writeUnique(dir, safeStem(stem), ext, data);
  return `documents/${kind}/${filename}`;
}

export function saveCvMarkdown(root, text) {
  if (typeof text !== 'string') throw new Error('CV must be a string');
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (normalized.length === 0) throw new Error('CV is empty');
  if (normalized.length > MAX_CV) throw new Error('CV is too long');
  try {
    writeFileSync(join(root, 'cv.md'), normalized + '\n', { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if (err.code === 'EEXIST') return false;
    throw err;
  }
  return true;
}
