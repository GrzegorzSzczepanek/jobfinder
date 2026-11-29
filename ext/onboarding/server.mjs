#!/usr/bin/env node
// First-run setup screen: node ext/onboarding/server.mjs  ->  http://127.0.0.1:3777
// Loopback only. It writes the candidate's files, so every request is checked for Host (DNS
// rebinding), Origin and a per-process CSRF token. Existing profile files are never overwritten.
import { execFile } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { buildAnswers, tunePortals } from './answers.mjs';
import { MAX_SIZE, saveCvMarkdown, saveUpload, UploadError } from './files.mjs';

const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const CAREER_OPS_VERSION = '1.40.0';
const DEFAULT_CORE = process.env.JOBFINDER_CORE || resolve(HERE, '../../career-ops');
const DEFAULT_PORT = 3777;
const HOST = '127.0.0.1';
const MAX_JSON = 300_000;
const SCRIPT_TIMEOUT_MS = 600_000;
const SCRIPT_MAX_BUFFER = 20 * 1024 * 1024;
const PDFTOTEXT_BIN = process.env.PDFTOTEXT_BIN || 'pdftotext';
const PDFTOTEXT_TIMEOUT_MS = 30_000;
const PDFTOTEXT_MAX_BUFFER = 2_000_000;
const COMPANIES_INSTALL_TIMEOUT_MS = 60_000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function logError(e) {
  console.error(`${e?.name}: ${e?.code ?? ''} ${String(e?.message).slice(0, 200)}`);
}

/** Basename of a client-supplied name, never longer than 100 chars. */
function safeName(name) {
  const base = String(name ?? '').split(/[\\/]/).pop() ?? '';
  return base.slice(0, 100);
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Plik lub formularz jest za duży');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** career-ops script, run against `root`. */
function script(core, root, args, input) {
  const promise = run(process.execPath, args, {
    cwd: core,
    env: { ...process.env, CAREER_OPS_ROOT: root },
    timeout: SCRIPT_TIMEOUT_MS,
    maxBuffer: SCRIPT_MAX_BUFFER,
  });
  if (input !== undefined) promise.child.stdin.end(input);
  return promise;
}

async function draftCvFromPdf(root) {
  const dir = join(root, 'documents', 'cv');
  const pdf = existsSync(dir) ? readdirSync(dir).sort().find((f) => f.endsWith('.pdf')) : undefined;
  if (!pdf) return false;
  try {
    const { stdout } = await run(PDFTOTEXT_BIN, ['-layout', join(dir, pdf), '-'], { timeout: PDFTOTEXT_TIMEOUT_MS, maxBuffer: PDFTOTEXT_MAX_BUFFER });
    return saveCvMarkdown(root, stdout);
  } catch {
    return false;
  }
}

async function ensureCv(root, form, notes) {
  if (typeof form.cv_text === 'string' && form.cv_text.trim()) {
    if (!saveCvMarkdown(root, form.cv_text)) notes.push('cv.md już istniał i został bez zmian.');
  } else if (!existsSync(join(root, 'cv.md'))) {
    notes.push((await draftCvFromPdf(root))
      ? 'cv.md to surowy tekst z PDF. Poproś agenta w career-ops, żeby go uporządkował, zanim ocenisz oferty.'
      : 'Brakuje cv.md: wklej treść CV albo wgraj CV w PDF.');
  }
}

async function writeAnswers(core, root, answers) {
  const { stdout } = await script(core, root, [join(core, 'onboard-write.mjs'), '--answers', '-', '--target', root], JSON.stringify(answers));
  return JSON.parse(stdout.slice(stdout.indexOf('{')));
}

// Only a portals.yml created just now is adjusted; an existing one belongs to the user.
async function tunePortalsStep(core, root, form, answers, written, notes) {
  if (!written.some((f) => f.endsWith('portals.yml'))) return;
  const portals = join(root, 'portals.yml');
  const cities = answers.portals.cities;
  writeFileSync(portals, tunePortals(readFileSync(portals, 'utf8'), { cities, remote: form.remote === true, levels: form.levels }), { mode: 0o600 });
  chmodSync(portals, 0o600);
  if (core === root && core === DEFAULT_CORE) {
    await run(process.execPath, [resolve(HERE, '../../scripts/companies.mjs'), 'install'], { timeout: COMPANIES_INSTALL_TIMEOUT_MS });
    notes.push('Dodano zapisane listy firm do skanowania.');
  }
}

function ensureTracker(root) {
  const tracker = join(root, 'data', 'applications.md');
  if (!existsSync(tracker)) {
    mkdirSync(dirname(tracker), { recursive: true });
    writeFileSync(tracker, '# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|------|---------|------|-------|--------|-----|--------|-------|\n', { mode: 0o600 });
  }
}

async function setup(core, root, form) {
  let answers;
  try {
    answers = buildAnswers(form);
  } catch (e) {
    throw new HttpError(400, `Popraw pole: ${e.message}`);
  }
  const notes = [];
  await ensureCv(root, form, notes);
  const { written, kept } = await writeAnswers(core, root, answers);
  await tunePortalsStep(core, root, form, answers, written, notes);
  await script(core, root, [join(core, 'doctor.mjs'), '--json', '--init-templates']).catch(() => {
    notes.push('Nie udało się utworzyć plików szablonowych (doctor.mjs).');
  });
  ensureTracker(root);
  if (kept.length) notes.push('Istniejące pliki profilu zostały zachowane, więc nowe odpowiedzi ich nie zmieniły.');
  notes.push('Zanim zaczniesz oceniać oferty, powiedz agentowi w career-ops: "uzupełnij mój profil z CV i dokumentów".');
  return { ok: true, written, kept, notes };
}

export function createSetupServer({ core = DEFAULT_CORE, root = core } = {}) {
  const token = randomBytes(24).toString('hex');
  const page = readFileSync(join(HERE, 'page.html'), 'utf8').replaceAll('__CSRF_TOKEN__', token);
  let busy = false;

  const exclusive = async (task) => {
    if (busy) throw new HttpError(409, 'Poprzednia operacja jeszcze trwa');
    busy = true;
    try {
      return await task();
    } finally {
      busy = false;
    }
  };

  const authorize = (req) => {
    const { port } = server.address();
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (HOST === '::1') hosts.push(`[::1]:${port}`);
    if (!hosts.includes(req.headers.host)) throw new HttpError(403, 'Niedozwolony host');
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'GET' && url.pathname === '/') return url;
    if (req.method !== 'POST') throw new HttpError(404, 'Nie znaleziono');

    const origin = req.headers.origin;
    const sent = Buffer.from(String(req.headers['x-csrf-token'] ?? ''));
    if ((origin && origin !== `http://${req.headers.host}`) || sent.length !== token.length || !timingSafeEqual(sent, Buffer.from(token))) {
      throw new HttpError(403, 'Odśwież stronę i spróbuj ponownie');
    }
    return url;
  };

  const server = createServer(async (req, res) => {
    const nonce = randomBytes(16).toString('base64');
    const reply = (status, type, body) => {
      res.writeHead(status, {
        'content-type': type,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`,
      });
      res.end(body);
    };
    const json = (status, body) => reply(status, 'application/json; charset=utf-8', JSON.stringify(body));
    try {
      const url = authorize(req);
      if (req.method === 'GET' && url.pathname === '/') return reply(200, 'text/html; charset=utf-8', page.replaceAll('__CSP_NONCE__', nonce));
      if (url.pathname === '/api/upload') {
        const data = await readBody(req, MAX_SIZE);
        const name = safeName(url.searchParams.get('name'));
        try {
          return json(200, { ok: true, path: saveUpload(root, { kind: url.searchParams.get('kind'), name: url.searchParams.get('name'), data }) });
        } catch (e) {
          // Sending the same template again (a retried form) is not an error.
          const template = join(root, 'resume.tex');
          if (url.searchParams.get('kind') === 'latex' && existsSync(template) && readFileSync(template).equals(data)) {
            return json(200, { ok: true, path: 'resume.tex' });
          }
          if (e instanceof UploadError) throw new HttpError(400, `Nie zapisano pliku ${name}: ${e.message}`);
          logError(e);
          throw new HttpError(400, `Nie zapisano pliku ${name}: nie udało się zapisać pliku`);
        }
      }
      if (url.pathname === '/api/setup') {
        let form;
        try {
          form = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8'));
        } catch (e) {
          throw e instanceof HttpError ? e : new HttpError(400, 'Niepoprawny formularz');
        }
        return json(200, await exclusive(() => setup(core, root, form)));
      }
      if (url.pathname === '/api/scan') {
        return json(200, await exclusive(async () => {
          if (!existsSync(join(root, 'portals.yml'))) throw new HttpError(400, 'Najpierw zapisz ustawienia');
          const { stdout } = await script(core, root, [join(core, 'scan.mjs'), '--quiet']);
          const added = stdout.match(/New offers added:\s+(\d+)/)?.[1] ?? '?';
          return { ok: true, message: `Nowe oferty: ${added}. Zobaczysz je w web UI career-ops: Pipeline, zakładka Inbox.` };
        }));
      }
      throw new HttpError(404, 'Nie znaleziono');
    } catch (e) {
      if (!(e instanceof HttpError)) logError(e);
      return json(e.status ?? 500, { error: e instanceof HttpError ? e.message : 'Błąd serwera, szczegóły w terminalu' });
    }
  });
  return { server, token };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (!existsSync(join(DEFAULT_CORE, 'onboard-write.mjs'))) {
    console.error(`Najpierw zainstaluj career-ops: npx @santifer/career-ops@${CAREER_OPS_VERSION} init`);
    process.exit(1);
  }
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  createSetupServer().server.listen(port, HOST, () => console.log(`Ekran startowy: http://${HOST}:${port}`));
}
