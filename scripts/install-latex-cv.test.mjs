import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patchEnvelope, patchRoute } from './install-latex-cv.mjs';

const envelopeSource = String.raw`export function parseCvEnvelope(text) {
  const html = text;
  if (!/<\/html\s*>/i.test(html)) {
    return { ok: false, error: "The CV was cut off before its closing </html> tag — the output is incomplete." };
  }
}

export function createCvEnvelopeFilter() {
  return {
    result() {
      return parseCvEnvelope(raw);
    },
  };
}
`;

const routeSource = `import { renderAndMarkPdf, writeCvHtml, pdfRunOutcome } from "@/lib/pdf-render.mjs";
import { createCvEnvelopeFilter, type CvEnvelope } from "@/lib/cv-envelope.mjs";

async function POST() {
  const userTemplatesDir = dataRoot
    ? await resolveUserTemplatesDir(codeRoot, dataRoot)
    : undefined;
  try {
    const prompt = buildPrompt({
      kind,
    });
  } catch {}
      const cvFilter = kind === "pdf" ? createCvEnvelopeFilter() : null;
          const result = await renderAndMarkPdf({
            spawnFn: spawn,
          });
}
`;

test('the envelope learns a JSON mode and passes its options through', () => {
  const out = patchEnvelope(envelopeSource);
  assert.match(out, /export function parseCvEnvelope\(text, \{ json = false \} = \{\}\)/);
  assert.match(out, /if \(json\) \{/);
  assert.match(out, /export function createCvEnvelopeFilter\(options\)/);
  assert.match(out, /return parseCvEnvelope\(raw, options\);/);
  assert.match(out, /<\/html> tag — the output is incomplete/);
});

test('the route prefers the LaTeX prompt and renderer when resume.tex exists', () => {
  const out = patchRoute(routeSource);
  assert.match(out, /import \{ latexCvPrompt, renderAndMarkLatexPdf \} from "@\/lib\/latex-cv\.mjs";/);
  assert.match(out, /const latexPrompt = dataRoot && pdfPaths/);
  assert.match(out, /const prompt = latexPrompt \?\? buildPrompt\(\{/);
  assert.match(out, /createCvEnvelopeFilter\(\{ json: latexPrompt !== null \}\)/);
  assert.match(out, /await \(latexPrompt !== null \? renderAndMarkLatexPdf : renderAndMarkPdf\)\(\{/);
});

test('a source without the expected shape is refused instead of half-patched', () => {
  assert.throws(() => patchEnvelope('export function parseCvEnvelope(text) {}'), /expected exactly one match/);
  assert.throws(() => patchRoute('const prompt = buildPrompt({'), /expected exactly one match/);
});
