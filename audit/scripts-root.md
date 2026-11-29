# Audit: scripts/ + root files (read-only)

Scope: `scripts/companies.mjs`, `scripts/llm-eval.mjs`, `scripts/odysseus_import.py`,
`scripts/render-latex-cv.mjs`, `scripts/schedule-scan.sh`, `scripts/tailor-cv.mjs`,
`scripts/*.test.mjs`, `scripts/test_odysseus_import.py`, `.env.example`, `.gitignore`, `README.md`.

Method: read every in-scope file; `git ls-files`; `git log -p --all -S'sk-'` and
`-G '(API_KEY|AKIA|SECRET|password|token|PRIVATE KEY|Bearer|ghp_|xox[baprs]-)'`;
`git log -p --all | grep -E '/Users/|/home/'; git grep` for emails; `git check-ignore` on data dirs.

Secret history result: **no real secrets, keys, private keys, tokens, or absolute user paths found**
in tracked files or in `git log -p --all`. The only `sk-*`/email strings are deliberate fakes in
`scripts/test_odysseus_import.py` (`sk-deep-123456`, `sk-kimi-123456`, `me@test`) and public
board/ATS domains. `.env` has never been committed.

| file:line | category | severity | description | suggested fix |
|---|---|---|---|---|
| `scripts/companies.mjs:12` | hardcode | medium | `const CORE = join(ROOT, 'career-ops')` fixes the checkout dir; no CLI/env override, unlike other scripts' `--root`. | Accept `--core` / `CAREER_OPS_ROOT` and default to the current path. |
| `scripts/companies.mjs:13` | hardcode | low | `PROVIDERS = ['traffit','erecruiter','peopleforce','careers-page']` duplicates the provider ids already present in `ext/providers/`. | Derive from `readdirSync('ext/providers')` or a shared manifest. |
| `scripts/companies.mjs:53` | hardcode | low | Data filenames `boards-pl.json` / `companies-wroclaw.json` hardcoded. | Move to a named const / `--data` flag. |
| `scripts/companies.mjs:55` | hardcode | medium | Imports a deep dependency-internal path `career-ops/node_modules/js-yaml/dist/js-yaml.mjs`; breaks on js-yaml layout/version changes. | Use `import('js-yaml')` resolved via `createRequire` in `CORE`, or validate with a small local YAML check. |
| `scripts/llm-eval.mjs:10-11` | hardcode | low | Model names `deepseek-flash`, `kimi-k3.1-pro` and URLs `api.deepseek.com` / `api.moonshot.ai/v1` baked in (overridable only via env). | Already env-overridable; document defaults in `.env.example` and centralise (see refactor row). |
| `scripts/llm-eval.mjs:30,35` | hardcode | low | `'career-ops'` and `'career-ops/.env'` literal checkout path repeated in two places. | Single `const CORE` + optional `--core`/`CAREER_OPS_ROOT`. |
| `scripts/odysseus_import.py:27` | hardcode | medium | `KEY_HOSTS = {"api.deepseek.com": ..., "api.moonshot.ai": ...}` re-encodes the provider host→key mapping that already lives in `llm-eval.mjs:10-11`. | Extract one shared provider config (JSON/`.mjs` imported by both, or env). |
| `scripts/odysseus_import.py:28,30-38` | hardcode | low | Board domains, offer-path regexes, LinkedIn alert senders, and the ATS tuple are inlined constants. | Fine as defaults; consider loading from `ext/data/*.json` if they should be user-editable. |
| `scripts/odysseus_import.py:175,185,208,242` | hardcode | low | Tuning values `timeout=60`, `2_000_000` byte cap, `text[:20000]`, `--days default=14`. | Promote to named constants / CLI flags where users may tune. |
| `scripts/odysseus_import.py:241` | hardcode | low | `--odysseus` default `Path.home() / "odysseus"` assumes dir name/location. | Default is overridable; note it in usage or read `ODYSSEUS_HOME`. |
| `scripts/render-latex-cv.mjs:10` | hardcode | medium | `CORE = resolve(..., '../career-ops')` fixed; `--root` only changes the data root, not the core checkout. | Add `--core`/`CAREER_OPS_ROOT` for symmetry with `--root`. |
| `scripts/render-latex-cv.mjs:32` | hardcode | low | Build `timeout: 180_000` ms fixed. | Named const / flag. |
| `scripts/render-latex-cv.mjs:47` | hardcode | low | Manifest path `data/pdf-index.tsv` fixed relative to root. | Named const; matches career-ops convention — document it. |
| `scripts/render-latex-cv.mjs:56` | hardcode | low | `toLocaleDateString('sv-SE')` used implicitly to get `YYYY-MM-DD`; opaque dependency on a locale. | Use `new Date().toISOString().slice(0,10)` for an explicit format. |
| `scripts/tailor-cv.mjs:7` | hardcode | low | Default source `new URL('../career-ops/resume.tex', import.meta.url)` fixes the template path. | Default is overridable via 3rd arg; reuse the same `CORE` constant. |
| `scripts/schedule-scan.sh:6-7` | hardcode | low | `label=local.jobfinder.scan`, plist at `$HOME/Library/LaunchAgents/...` — macOS-only, no override. | Accept `--label`; guard/document macOS-only. |
| `scripts/schedule-scan.sh:9,29` | hardcode | low | Default hour `9` and fixed `Minute 0`; no day-of-week support. | Expose minute/day as optional args. |
| `README.md:8,17` | hardcode | low | Version pin `@santifer/career-ops@1.40.0` appears twice and must be bumped manually in two places. | State version once or reference `.env.example`/script constant. |
| `.gitignore:205` (`/career-ops/`) | leak | medium | Candidate data (CV, `documents/`, `resume.tex`, `data/`) is only protected because it lives under `/career-ops/`. `render-latex-cv.mjs --root <dir>` and `tailor-cv.mjs <out.tex>` write wherever told, so a CV/PDF generated in-repo would be tracked. | Add repo-wide ignores: `/documents/`, `resume.tex`, `*.pdf`, `data/pdf-index.tsv`, `*.eml`. |
| `README.md:29-33` ("Dane") | leak | low | Data section lists only `ext/data/` public links; it does not say candidate PII (CV/LinkedIn/diplomas) is written into the gitignored `career-ops/`. | Add one line: candidate files live in `career-ops/` (gitignored). |
| `scripts/odysseus_import.py:168-237` | refactor | medium | `sync_mail` is ~70 lines mixing IMAP search/fetch, DMARC/classify, routing (alerts/offers/replies), subprocess dispatch, and state persistence. | Split into fetch loop + `route_*` helpers; test each in isolation (already has fakes). |
| `scripts/tailor-cv.mjs` vs `scripts/render-latex-cv.mjs:24` | refactor | medium | Both read the default `career-ops/resume.tex` and call `applyTailoring`; `tailor-cv` is a strict subset of `render-latex-cv` (no fact gate/compile). Duplicate default-path logic. | Drop `tailor-cv.mjs` or have `render-latex-cv` accept a `--tex-only` mode; share the source-resolution code. |
| `scripts/odysseus_import.py:165` | refactor | low | Invokes `subprocess.run(["node", ...])` from PATH, while `llm-eval.mjs:36` / `render-latex-cv.mjs:30` use `process.execPath`. Under launchd/cron `node` may be absent. | Resolve node via `shutil.which("node")` and fail with a clear message, or pass an explicit path. |
| `.env.example:1-4` | refactor | low | Documents `DEEPSEEK_MODEL`/`MOONSHOT_MODEL` but not the `DEEPSEEK_BASE_URL`/`MOONSHOT_BASE_URL` vars that `llm-eval.mjs:22-23` actually reads. | Add the two `*_BASE_URL=` lines and a comment. |
| `scripts/schedule-scan.sh:14-32` | refactor | medium | Unquoted heredoc interpolates `$core`/`$node` raw into XML; only `< > &` are rejected (`:15`), so paths with `"`, spaces, or `$` produce an invalid/incorrect plist. `$(command -v node)` (`:14`) can be empty and silently emits a broken plist. | XML-escape `$core`/`$node`, reject empty `node`, and error on `"`/`'`/space or quoted heredoc with `launchctl` args via a wrapper script. |
| `scripts/companies.mjs:36-41` | refactor | low | `linkProviders` mutates `career-ops/.git/info/exclude` as a side effect on every install, coupling this repo to the external checkout's git internals. | Document it, or use a tracked `.gitignore` fragment in career-ops instead of editing `.git/info/exclude`. |

## Notes
- No dead code found in the in-scope scripts; test files are exercised by the README test command (`README.md:40`).
- `scripts/schedule-scan.sh` is POSIX `sh` with `set -eu`; the only quoting risk is the plist heredoc above.
