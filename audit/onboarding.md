# Onboarding audit — `ext/onboarding`

Read-only review of `server.mjs`, `answers.mjs`, `files.mjs`, `page.html` and their tests.
Scope note: the server binds to `127.0.0.1` only (`server.mjs:190`) and validates Host + Origin +
CSRF (`server.mjs:134-142`), which is correct — those are *not* findings. What follows are genuine
gaps confirmed by reading the cited lines.

| file:line | category | severity | description | suggested fix |
|---|---|---|---|---|
| `server.mjs:17` | hardcode | medium | `DEFAULT_CORE = resolve(HERE, '../../career-ops')` hardcodes the career-ops location; nothing lets a user point at another install. | Read `CAREER_OPS_DIR` / `--core` from env/argv, keep this path only as fallback. |
| `server.mjs:18` | hardcode | medium | `MAX_UPLOAD = 10 * 1024 * 1024` duplicates `files.mjs:4` `MAX_SIZE`; two limits can drift apart. | Export one limit from a shared module and import it in both files. |
| `server.mjs:19` | hardcode | low | `MAX_JSON = 300_000` magic body limit, unrelated to any documented field max. | Derive from the largest field (`about`/`cv_text`) or make it an env-configured constant. |
| `server.mjs:44-45` | hardcode | low | Child-process `timeout: 600_000` and `maxBuffer: 20 * 1024 * 1024` are inline magic numbers repeated for every spawned script. | Centralise in a `script()` options constant, optionally env-overridable. |
| `server.mjs:56` | hardcode | low | `pdftotext` invoked with `timeout: 30_000`, `maxBuffer: 2_000_000` inline; binary name `'pdftotext'` is also hardcoded. | Hoist constants; allow `PDFTOTEXT_BIN` override. |
| `server.mjs:88` | hardcode | low | `companies.mjs install` hardcodes `timeout: 60_000`. | Reuse the shared script-timeout constant. |
| `server.mjs:134` | hardcode | low | Allowed Hosts are rebuilt as `['127.0.0.1:'+port, 'localhost:'+port]`; extra loopback names (e.g. `[::1]`) can't be configured. | Derive from a configurable host allowlist; include IPv6 loopback. |
| `server.mjs:186` | hardcode | medium | Pinned dependency `@santifer/career-ops@1.40.0` hardcoded in the error message (same pin in `README.md:8,18`); version can drift from what's installed. | Read the expected version from package/config once and interpolate. |
| `server.mjs:189` | hardcode | low | Default port `3777` inline (`Number(process.env.PORT) || 3777`); `PORT` is the only configurable value. | Move default to a named `DEFAULT_PORT`/document it in `.env.example`. |
| `server.mjs:190` | hardcode | low | Bind address `'127.0.0.1'` is hardcoded. Correct for safety; just not configurable/documented. | Extract `HOST` constant (keep loopback default; do not default to `0.0.0.0`). |
| `answers.mjs:1` | hardcode | low | `LEVELS` enum hardcoded; mirrored by checkbox values in `page.html:323-326` and validated again in tests. | Export the enum and generate the UI/test values from it. |
| `answers.mjs:5-10` | hardcode | low | `LEVEL_NEGATIVES` title-keyword lists (Polish + English) baked into code. | Move to a data/config file so new titles don't require code edits. |
| `answers.mjs:16-17` | hardcode | low | 200-char single-line cap is a magic number repeated in the message string. | Named constant used for both check and message. |
| `answers.mjs:43-44` | hardcode | low | Experience range `0..60` magic numbers duplicated in text. | Named `MIN_YEARS`/`MAX_YEARS` constants. |
| `answers.mjs:96-97` | hardcode | low | `about` 5000-char cap duplicates `page.html:301` `maxlength="5000"` and `page.html:302` hint. | Single source of truth shared with the page. |
| `answers.mjs:128` | hardcode | low | `experience_filter: { stretch_years: 1 }` — unexplained magic. | Named constant / documented policy value. |
| `answers.mjs:134` | hardcode | medium | `currency: 'PLN'` and default `'negotiable'` are hardcoded — assumes the Polish market with no override. | Configurable currency/default per profile. |
| `answers.mjs:138` | hardcode | medium | `timezone: 'Europe/Warsaw'` hardcoded regardless of `city`/`country`. | Derive from user input or config; don't force Warsaw. |
| `answers.mjs:139` | hardcode | low | `'European Union'` appended to `authorized_in` unconditionally. | Make the union/region configurable. |
| `answers.mjs:142` | hardcode | low | `spend_tier: 'standard'` hardcoded. | Config/tier input. |
| `answers.mjs:163` | hardcode | low | Remote aliases `"Remote"`, `"Zdalnie"`, `"Zdalna"` hardcoded. | Config list of remote synonyms. |
| `server.mjs:86` | leak | high | `writeFileSync(portals, ...)` writes the candidate's personalised `portals.yml` (cities, exclusions) with **no `mode`**, so it inherits the process umask and may be world-readable — unlike `files.mjs` which forces `0o600`. | Pass `{ mode: 0o600 }` (and consider fsync) like the other writers. |
| `server.mjs:98` | leak | medium | `writeFileSync(tracker, ...)` for `data/applications.md` also omits `mode`; the tracker later holds candidate application data. | Write with `mode: 0o600`. |
| `server.mjs:79` | leak | low | Full candidate answers (name, email, phone, LinkedIn, GitHub, about) are serialised to the child process via `JSON.stringify(answers)` on stdin. Not written to logs, but PII crosses a process boundary unminimised. | Send only fields the writer needs, or document this path. (No logging of the payload observed.) |
| `server.mjs:155` | leak | low | Error response echoes `url.searchParams.get('name')` into `Nie zapisano pliku …`. Value is JSON-encoded so not XSS, but reflects client input in messages. | Use a fixed message plus sanitised/logged detail. |
| `server.mjs:155` | leak | medium | This same response also serialises `e.message` from `files.mjs`, whose symlink error embeds an absolute path (`files.mjs:47`), leaking server filesystem paths to the browser. | Return a generic message; keep the path in the server log only. |
| `server.mjs:177` | leak | low | `console.error(e)` prints non-HTTP errors (and stacks) to the terminal; setup/writer errors can include candidate field data in messages. | Log a redacted code + message, avoid dumping objects. |
| `server.mjs:136` | leak | low | `GET /` returns the page containing the per-process CSRF token (`server.mjs:106-107`) with no Origin check (only POST checks Origin at `:140`). Loopback + CSP mitigate this, but the token is served on an unauthenticated GET. | Acceptable for loopback; if hardening, serve token via a separate authenticated endpoint. |
| `server.mjs:127` | leak | low | CSP relies on `script-src 'unsafe-inline'; style-src 'unsafe-inline'` (required by the single-file page). Weakens CSP even though the page has no HTML-injection sinks. | Nonce the inline `<script>`/`<style>` and drop `unsafe-inline`. |
| `files.mjs:9` + `files.mjs:94` | leak | medium | Extension whitelist allows `png/jpg/jpeg/docx` but only PDFs are content-checked (`isPdf`). PNG/JPG/DOCX/TXT are stored on disk with **no content validation**, then later processed. | Magic-byte/zip-header check per type, or restrict to PDF+text until validated. |
| `page.html:365` (also `:370,:375,:380`) | leak | low | UI `accept` includes `.doc` (indistinguishable from `.docx` client-side) while `files.mjs:9` only permits `docx`; `.doc` uploads always fail with "Unsupported file type". UI/server contract mismatch. | Align the accept list with `DOCUMENT_EXTENSIONS`, or add `doc` server-side. |
| `page.html:365` | refactor | low | UI accept lists omit the image types the server accepts (`png/jpg/jpeg`), and the label says "PDF, DOCX, MD, TXT". | Generate accept/hint text from the shared extension set. |
| `page.html:281` | hardcode | low | `value="Poland"` default country baked into HTML. | Default from config/locale, not markup. |
| `page.html:343` | hardcode | low | `value="Wrocław"` default city baked into HTML. | Leave empty or populate from config. |
| `page.html:301` | hardcode | low | `maxlength="5000"` duplicates `answers.mjs:96`. | Shared constant rendered into the template. |
| `server.mjs:63-103` | refactor | medium | `setup()` is a ~40-line orchestration doing CV drafting, answer writing, portal tuning, company install, doctor templates, tracker creation and notes — many responsibilities and side effects. | Split into named steps (`ensureCv`, `writeAnswers`, `tunePortals`, `initTemplates`, `ensureTracker`). |
| `server.mjs:120-181` | refactor | medium | Single `createServer` handler mixes routing, Host/Origin/CSRF auth and three endpoint bodies inline. | Extract `authorize(req)` and per-route handlers. |
| `answers.mjs:59-147` | refactor | medium | `buildAnswers` is a long function mixing validation, normalisation and output-shape assembly. | Split validation/normalisation from the response-structure builder. |
| `answers.mjs:190-228` | refactor | medium | `dropTitleNegatives` re-implements line-based YAML parsing and hardcodes the same level→keyword map already in `LEVEL_NEGATIVES` (`:5-10`). Fragile and duplicated. | Use `js-yaml` (already a dependency in the writer) and reuse `LEVEL_NEGATIVES`. |
| `answers.mjs:149-167` | refactor | medium | `locationBlock` pushes every city into both `always_allow` and `allow`, duplicating entries identically — likely unintended. | Decide semantics: `always_allow` cities vs `allow` additional cities. |
| `page.html:404-407` | refactor | low | Static `#result` markup (heading + hint) is discarded by `showResult` (`page.html:532-544`), which removes all children and rebuilds them — dead initial content. | Keep an empty container, or have `showResult` update existing nodes. |
| `page.html:506-508`, `:569-571`, `:591-592` | refactor | low | CSRF header construction is duplicated three times. | One `authHeaders(extra)` helper. |
| `page.html:248` + `page.html:412` | refactor | low | The privacy notice sentence is duplicated verbatim (header + footer). | Single source rendered twice or include once. |
| `server.mjs:18` + `files.mjs:4` | refactor | medium | The 10 MB upload cap exists in two places; `readBody` and `saveUpload` both enforce it. | Single exported constant checked in one layer. |
| `server.mjs:52-55` | refactor | low | `draftCvFromPdf` picks the first `.pdf` from `readdirSync` (unsorted) — non-deterministic when several PDFs exist. | Sort/pick explicitly or use the upload path returned to the caller. |
| `server.mjs:83-91` | refactor | low | Portal tuning only runs when `written` includes `portals.yml`, and company install only when `core === root === DEFAULT_CORE`; both conditions are subtle and untested in isolation. | Encode as explicit conditions with tests for each branch. |
| `page.html:419-422` | hardcode | low | API paths (`/api/upload`, `/api/setup`, `/api/scan`) and `__CSRF_TOKEN__` sentinel are hardcoded in the page while the server hardcodes the matching routes — two lists to keep in sync. | Generate route constants in one place (or assert parity in a test). |
| `server.test.mjs:39` | refactor | low | Test hardcodes `'x'.repeat(48)`, coupling to `randomBytes(24).toString('hex')` (`server.mjs:106`) token length; breaks silently if the token length changes. | Derive the wrong-length token from `token.length`. |
| `server.mjs:51-61` vs `server.mjs:95-98` | refactor | low | Both `draftCvFromPdf` and `setup` call `saveCvMarkdown`/`existsSync(cv.md)`; CV-creation logic is split across two functions with overlapping "already exists" handling. | Consolidate CV bootstrapping into one helper returning `{created, note}`. |

## Notes / non-findings

- `server.mjs:190` binds `127.0.0.1`, not `0.0.0.0` — correct.
- Host allow-list (`server.mjs:134`), Origin check (`server.mjs:140-142`) and constant-time CSRF compare (`server.mjs:142`) are present.
- Path traversal in upload names is neutralised by `safeStem`/`splitName`/`writeUnique` (`files.mjs:23-62`) and covered by tests.
- Files are created with `wx` (no overwrite) and `0o600`/`0o700` in `files.mjs` — good; the gap is only in `server.mjs` writes (`:86`, `:98`).
- `execFile` (not a shell) is used for `pdftotext` and child scripts, so the PDF path is not shell-injectable.
- No secrets are present in `page.html`; the token is injected at runtime (`server.mjs:107`).
