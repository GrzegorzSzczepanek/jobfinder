import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { latexCvPrompt, latexSlots, renderAndMarkLatexPdf } from "../../src/lib/latex-cv.mjs";
import { parseCvEnvelope } from "../../src/lib/cv-envelope.mjs";

const TEX = String.raw`\newcommand{\project}[3]{x}
\begin{document}
\begin{itemize}
    \item First \textbf{one}.
%   \item Commented.
    \item Second.
\end{itemize}
\section{Technical Skills}
\textbf{AI / ML:}
PyTorch\\
\section{Selected Projects}
\project
    {Alpha --- Study}
    {Python}
% \project
%     {Hidden}
\begin{tabularx}{\textwidth}{@{}X@{}}
    \textbf{Gamma}
\end{tabularx}
\section{Languages}
\end{document}`;

const layout = () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "latex-cv-"));
  const coreRoot = path.join(base, "career-ops");
  fs.mkdirSync(path.join(base, "scripts"), { recursive: true });
  fs.mkdirSync(coreRoot);
  fs.writeFileSync(path.join(base, "scripts", "render-latex-cv.mjs"), "");
  return { coreRoot, dataRoot: coreRoot };
};

test("lists the editable slots, ignoring comments", () => {
  const slots = latexSlots(TEX);
  assert.deepEqual(slots.items, ["item-0: First \\textbf{one}.", "item-1: Second."]);
  assert.deepEqual(slots.skills, ["AI / ML"]);
  assert.deepEqual(slots.projects, ["Alpha --- Study", "Gamma"]);
});

test("no resume.tex keeps the HTML pipeline", () => {
  const dirs = layout();
  assert.equal(latexCvPrompt({ ...dirs, input: "1" }), null);
  fs.writeFileSync(path.join(dirs.dataRoot, "resume.tex"), TEX);
  const prompt = latexCvPrompt({ ...dirs, input: "1" });
  assert.match(prompt, /one JSON object/);
  assert.match(prompt, /item-1: Second\./);
});

test("a JSON envelope is accepted only in a LaTeX run, and only as a complete object", () => {
  const wrap = (body) => `<<cv-html format="a4">>\n${body}\n<</cv-html>>\n`;
  assert.equal(parseCvEnvelope(wrap('{"profile":"x"}'), { json: true }).ok, true);
  assert.equal(parseCvEnvelope(wrap('{"profile":"x"}')).ok, false);
  for (const bad of ['{"profile":', "[1]", "null", "<html></html>"]) {
    assert.equal(parseCvEnvelope(wrap(bad), { json: true }).ok, false, bad);
  }
});

const spawner = (codes, calls) => (_exec, args) => {
  calls.push(args);
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = Object.assign(new EventEmitter(), { setEncoding() {} });
  const { code, stderr = "" } = codes.shift();
  queueMicrotask(() => { child.stderr.emit("data", stderr); child.emit("close", code); });
  return child;
};

test("marks the tracker only after a successful render and removes the spec", async () => {
  const dirs = layout();
  const scratch = path.join(dirs.dataRoot, "tmp");
  fs.mkdirSync(scratch);
  const pdfPaths = { html: path.join(scratch, "cv-web-001.html"), finalPdf: path.join(dirs.dataRoot, "output", "a.pdf") };
  const args = (calls, codes) => ({ ...dirs, spawnFn: spawner(codes, calls), execPath: "node", pdfPaths, reportNum: "001" });

  let calls = [];
  fs.writeFileSync(pdfPaths.html, "{}");
  const failed = await renderAndMarkLatexPdf(args(calls, [{ code: 1, stderr: "noise\n❌ Fact check failed" }]));
  assert.deepEqual(failed, { kind: "render-failed", error: "❌ Fact check failed" });
  assert.equal(calls.length, 1);
  assert.equal(fs.existsSync(pdfPaths.html), false);

  calls = [];
  const done = await renderAndMarkLatexPdf(args(calls, [{ code: 0 }, { code: 0 }]));
  assert.deepEqual(done, { kind: "rendered", warnings: [] });
  assert.match(calls[1][0], /mark-pdf-ready\.mjs$/);
});
