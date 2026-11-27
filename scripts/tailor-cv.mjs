#!/usr/bin/env node
// Applies a tailoring spec (JSON) to career-ops/resume.tex and writes a new .tex file.
// Usage: node scripts/tailor-cv.mjs <spec.json> <out.tex> [source.tex]
import { readFileSync, writeFileSync } from 'node:fs';
import { applyTailoring } from '../ext/cv/tailor.mjs';

const [specFile, outFile, source = new URL('../career-ops/resume.tex', import.meta.url)] = process.argv.slice(2);
if (!specFile || !outFile) {
  console.error('usage: node scripts/tailor-cv.mjs <spec.json> <out.tex> [source.tex]');
  process.exit(1);
}
try {
  const out = applyTailoring(readFileSync(source, 'utf8'), JSON.parse(readFileSync(specFile, 'utf8')));
  // 'wx': never overwrite an existing file, least of all the source template.
  writeFileSync(outFile, out, { flag: 'wx' });
  console.log(outFile);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
