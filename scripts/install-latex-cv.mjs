#!/usr/bin/env node
// Adds the "pdf" run that tailors a user-owned resume.tex into a career-ops web checkout.
// Usage: node scripts/install-latex-cv.mjs [--core <career-ops dir>] [--check] [--force]
//
// The new files live in ext/career-ops-web; the two existing files get small, verified
// insertions. Every replacement must match exactly once, and nothing is written unless
// the whole plan succeeds.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const ASSETS = join(REPO, 'ext', 'career-ops-web');

const ENVELOPE_GUARD = String.raw`  if (!/<\/html\s*>/i.test(html)) {
    return { ok: false, error: "The CV was cut off before its closing </html> tag — the output is incomplete." };
  }`;

const ENVELOPE_GUARD_JSON = String.raw`  if (json) {
    // A LaTeX run emits a content spec instead of a document.
    let spec;
    try { spec = JSON.parse(html); } catch { /* refused below */ }
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
      return { ok: false, error: "The CV envelope does not hold a complete JSON object." };
    }
  } else if (!/<\/html\s*>/i.test(html)) {
    return { ok: false, error: "The CV was cut off before its closing </html> tag — the output is incomplete." };
  }`;

const ROUTE_TEMPLATES = `  const userTemplatesDir = dataRoot
    ? await resolveUserTemplatesDir(codeRoot, dataRoot)
    : undefined;
`;

const ROUTE_TEMPLATES_LATEX = `${ROUTE_TEMPLATES}  // A user-owned resume.tex replaces the HTML template for the whole pdf run.
  const latexPrompt = dataRoot && pdfPaths
    ? latexCvPrompt({ coreRoot: codeRoot, dataRoot, input, reportFile: pdfPaths.reportFile })
    : null;
`;

const ROUTE_IMPORT = `import { createCvEnvelopeFilter, type CvEnvelope } from "@/lib/cv-envelope.mjs";`;

function replaceOnce(source, from, to, file) {
  const count = source.split(from).length - 1;
  if (count !== 1) {
    throw new Error(`${file}: expected exactly one match for ${JSON.stringify(from.split('\n')[0].slice(0, 60))}, found ${count}`);
  }
  return source.replace(from, to);
}

export function patchEnvelope(source) {
  let out = replaceOnce(
    source,
    'export function parseCvEnvelope(text) {',
    'export function parseCvEnvelope(text, { json = false } = {}) {',
    'cv-envelope.mjs',
  );
  out = replaceOnce(out, ENVELOPE_GUARD, ENVELOPE_GUARD_JSON, 'cv-envelope.mjs');
  out = replaceOnce(
    out,
    'export function createCvEnvelopeFilter() {',
    'export function createCvEnvelopeFilter(options) {',
    'cv-envelope.mjs',
  );
  return replaceOnce(out, '      return parseCvEnvelope(raw);', '      return parseCvEnvelope(raw, options);', 'cv-envelope.mjs');
}

export function patchRoute(source) {
  let out = replaceOnce(
    source,
    ROUTE_IMPORT,
    `${ROUTE_IMPORT}\nimport { latexCvPrompt, renderAndMarkLatexPdf } from "@/lib/latex-cv.mjs";`,
    'run/route.ts',
  );
  out = replaceOnce(out, ROUTE_TEMPLATES, ROUTE_TEMPLATES_LATEX, 'run/route.ts');
  out = replaceOnce(out, '    const prompt = buildPrompt({', '    const prompt = latexPrompt ?? buildPrompt({', 'run/route.ts');
  out = replaceOnce(
    out,
    '      const cvFilter = kind === "pdf" ? createCvEnvelopeFilter() : null;',
    '      const cvFilter = kind === "pdf" ? createCvEnvelopeFilter({ json: latexPrompt !== null }) : null;',
    'run/route.ts',
  );
  return replaceOnce(
    out,
    '          const result = await renderAndMarkPdf({',
    '          const result = await (latexPrompt !== null ? renderAndMarkLatexPdf : renderAndMarkPdf)({',
    'run/route.ts',
  );
}

function plan(core, { force }) {
  if (!existsSync(join(REPO, 'scripts', 'render-latex-cv.mjs'))) {
    throw new Error('scripts/render-latex-cv.mjs is missing — run this from the repository');
  }
  const web = join(core, 'web');
  const files = {
    route: join(web, 'src', 'app', 'api', 'run', 'route.ts'),
    envelope: join(web, 'src', 'lib', 'cv-envelope.mjs'),
    lib: join(web, 'src', 'lib', 'latex-cv.mjs'),
    test: join(web, 'tests', 'lib', 'latex-cv.test.mjs'),
  };
  for (const key of ['route', 'envelope']) {
    if (!existsSync(files[key])) throw new Error(`not a career-ops web checkout: missing ${files[key]}`);
  }
  // career-ops finds the renderer as a sibling of the checkout.
  const renderer = join(core, '..', 'scripts', 'render-latex-cv.mjs');
  if (!existsSync(renderer)) throw new Error(`career-ops will not find the renderer at ${renderer}`);

  const routeSrc = readFileSync(files.route, 'utf8');
  const envelopeSrc = readFileSync(files.envelope, 'utf8');
  const writes = [];
  // Already-patched sources are left alone so a second run is a no-op.
  if (!routeSrc.includes('from "@/lib/latex-cv.mjs"')) writes.push([files.route, patchRoute(routeSrc)]);
  if (!envelopeSrc.includes('{ json = false } = {}')) writes.push([files.envelope, patchEnvelope(envelopeSrc)]);
  for (const [target, asset] of [[files.lib, 'latex-cv.mjs'], [files.test, 'latex-cv.web-test.mjs']]) {
    const wanted = readFileSync(join(ASSETS, asset), 'utf8');
    if (existsSync(target)) {
      if (readFileSync(target, 'utf8') === wanted) continue;
      if (!force) throw new Error(`${target} already exists with other content; pass --force to replace it`);
    }
    writes.push([target, wanted]);
  }
  return writes;
}

function main(argv) {
  const check = argv.includes('--check');
  const force = argv.includes('--force');
  const coreFlag = argv.indexOf('--core');
  const core = coreFlag === -1 ? join(REPO, 'career-ops') : resolve(argv[coreFlag + 1]);
  const writes = plan(core, { force });
  if (writes.length === 0) {
    console.log('LaTeX CV już podpięte — nic do zmiany.');
    return;
  }
  for (const [file] of writes) console.log(`${check ? 'would write' : 'write'} ${file}`);
  if (check) return;
  for (const [file, content] of writes) writeFileSync(file, content);
  console.log('Gotowe. Uruchom test: node --test <core>/web/tests/lib/latex-cv.test.mjs');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`❌ ${e.message}`);
    process.exit(1);
  }
}
