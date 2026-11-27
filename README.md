# jobfinder

Rozszerzenia do [career-ops](https://github.com/career-ops-hq/career-ops) pod polski rynek IT.

## Ekran startowy dla nowego użytkownika

```sh
npx @santifer/career-ops@1.40.0 init
node ext/onboarding/server.mjs           # http://127.0.0.1:3777
```

Formularz i pliki (CV, LinkedIn, dyplomy, referencje, własny `resume.tex`) tworzą profil, filtry i listę firm.
Istniejącego profilu nie nadpisuje.

## Włączenie scrapera ręcznie

```sh
npx @santifer/career-ops@1.40.0 init     # tworzy ./career-ops (poza gitem)
cd career-ops && claude                  # onboarding: CV, profil, role
cd .. && node scripts/companies.mjs install
cd career-ops && node scan.mjs           # oferty trafiają do data/pipeline.md
npm run ui                               # web UI: Pipeline -> Inbox
```

`install` podłącza providery (Traffit, eRecruiter, PeopleForce, strony karier) i dopisuje zapisane listy firm do
`portals.yml`. Kopia poprzedniego pliku: `career-ops/data/portals.before-install.yml`.
`--pages` dodaje też strony karier bez rozpoznanego systemu (wolniejsze, niska skuteczność).

Codzienny skan (macOS): `sh scripts/schedule-scan.sh install 9`.

## Dane

- `ext/data/boards-pl.json`: strony z ofertami (publiczne linki).
- `ext/data/companies-wroclaw.json`: strony firm, podstrony kariery, wykryte systemy. Część domen została zgadnięta.

JustJoin i NoFluffJobs są czytane przez `/api/`, które blokują w `robots.txt`. Korzystasz na własną odpowiedzialność.

## Dodatki

- `scripts/llm-eval.mjs`: ocena oferty przez DeepSeek lub Kimi.
- `scripts/odysseus_import.py`: klucze i alerty mailowe z lokalnego Odysseusa (tylko odczyt).
- `scripts/render-latex-cv.mjs`: CV z własnego `career-ops/resume.tex`.
  `node scripts/install-latex-cv.mjs` podpina go pod przycisk PDF w web UI career-ops.
  Instalator jest idempotentny: `--check` pokazuje plan bez zapisu, `--force` nadpisuje istniejące pliki.

## Testy

```sh
node --test ext/providers/*.test.mjs ext/cv/*.test.mjs ext/careers/*.test.mjs ext/companies/*.test.mjs ext/onboarding/*.test.mjs scripts/*.test.mjs
```

Test integracyjny ekranu startowego (`ext/onboarding/server.test.mjs`) uruchamia się tylko wtedy, gdy obok `ext/`
istnieje checkout `career-ops` (i jest `pdftotext`); inaczej jest pomijany.
