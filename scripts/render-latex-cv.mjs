#!/usr/bin/env node
// Builds a tailored CV from <data root>/resume.tex and a JSON spec, behind career-ops' fact gate.
// Usage: node scripts/render-latex-cv.mjs <spec.json> <out.pdf> <report#> [--root <career-ops data root>]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { applyTailoring } from '../ext/cv/tailor.mjs';
import { corePath } from './core-path.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE = corePath(ROOT);
const COMPILE_TIMEOUT_MS = 180_000;
const core = (file) => import(pathToFileURL(join(CORE, file)).href);

async function main(argv) {
  const rootFlag = argv.indexOf('--root');
  const root = rootFlag === -1 ? CORE : resolve(argv[rootFlag + 1]);
  const [specFile, outPdf, report] = rootFlag === -1 ? argv : argv.slice(0, rootFlag);
  if (!specFile || !outPdf?.endsWith('.pdf') || !/^\d+$/.test(report ?? '')) {
    throw new Error('usage: render-latex-cv.mjs <spec.json> <out.pdf> <report#> [--root <dir>]');
  }
  const source = join(root, 'resume.tex');
  const pdf = resolve(outPdf);
  const tex = pdf.replace(/\.pdf$/, '.tex');
  const tailored = applyTailoring(readFileSync(source, 'utf8'), JSON.parse(readFileSync(specFile, 'utf8')));
  mkdirSync(dirname(pdf), { recursive: true });
  // A PDF left over from an earlier run must not pass for this one.
  rmSync(pdf, { force: true });
  writeFileSync(tex, tailored);

  const run = spawnSync(
    process.execPath,
    [join(CORE, 'generate-latex.mjs'), tex, pdf, '--compile-only', '--source', source],
    { cwd: CORE, env: { ...process.env, CAREER_OPS_ROOT: root }, encoding: 'utf8', timeout: COMPILE_TIMEOUT_MS },
  );
  let result = null;
  try {
    result = JSON.parse(run.stdout.slice(run.stdout.indexOf('{')));
  } catch { /* reported below with stderr */ }
  if (!result?.compiled || !existsSync(pdf)) {
    rmSync(tex, { force: true });
    throw new Error(result?.factCheck?.reason || result?.compileError || run.stderr.trim() || 'LaTeX compilation failed');
  }
  if (result.factCheck?.verdict === 'warn') process.stderr.write(run.stderr);

  // The web UI and tracker tools find a report's CV through this manifest.
  const { applyManifestRow } = await core('generate-pdf.mjs');
  const { withPipelineLock } = await core('pipeline-lock.mjs');
  const manifest = join(root, 'data', 'pdf-index.tsv');
  mkdirSync(dirname(manifest), { recursive: true });
  await withPipelineLock(manifest, () => {
    const lines = existsSync(manifest) ? readFileSync(manifest, 'utf8').split('\n') : [];
    const row = {
      reportNum: report,
      pdf: relative(root, pdf).split(sep).join('/'),
      html: '',
      format: 'a4',
      date: new Date().toISOString().slice(0, 10),
      kind: 'cv',
    };
    writeFileSync(
      manifest,
      '# report\tpdf\thtml\tformat\tdate\tkind - written by generate-pdf.mjs, do not edit\n' +
        `${applyManifestRow(lines, row).join('\n')}\n`,
    );
  });
  console.log(pdf);
}

main(process.argv.slice(2)).catch((e) => {
  console.error(`❌ ${e.message}`);
  process.exit(1);
});
