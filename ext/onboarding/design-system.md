# System designu — onboarding

Spokojny, precyzyjny, redakcyjny. Paleta zielono-tealowa na prawie-neutralnych szarościach, ciasna siatka odstępów i role oparte na funkcji elementu.

## Paleta

### Akcent — `--c-accent-*` (10 kroków)

| Token | Wartość |
| --- | --- |
| `--c-accent-50` | `#f1f8f6` |
| `--c-accent-100` | `#ddeee9` |
| `--c-accent-200` | `#bedfd5` |
| `--c-accent-300` | `#98cdbd` |
| `--c-accent-400` | `#6fb8a2` |
| `--c-accent-500` | `#4a967f` |
| `--c-accent-600` | `#3d7b68` |
| `--c-accent-700` | `#326757` |
| `--c-accent-800` | `#2a5548` |
| `--c-accent-900` | `#22443a` |

### Neutrale — `--c-neutral-*` (12 kroków)

| Token | Wartość |
| --- | --- |
| `--c-neutral-0` | `#ffffff` |
| `--c-neutral-50` | `#f7f8f8` |
| `--c-neutral-100` | `#eff1f0` |
| `--c-neutral-200` | `#e4e7e6` |
| `--c-neutral-300` | `#d3d9d7` |
| `--c-neutral-400` | `#bbc4c1` |
| `--c-neutral-500` | `#9aa7a3` |
| `--c-neutral-600` | `#748680` |
| `--c-neutral-700` | `#586561` |
| `--c-neutral-800` | `#424c49` |
| `--c-neutral-900` | `#2d3432` |
| `--c-neutral-950` | `#1a1e1d` |

## Tokeny semantyczne

Wszystkie mapują się na rampy palety.

- `--bg` — tło strony (`--c-neutral-50`)
- `--surface` — wypukła powierzchnia (`--c-neutral-0`)
- `--surface-sunken` — wgłębiona powierzchnia (`--c-neutral-100`)
- `--text` — tekst podstawowy (`--c-neutral-900`)
- `--text-muted` — tekst drugorzędny (`--c-neutral-600`)
- `--text-subtle` — tekst pomocniczy (`--c-neutral-500`)
- `--border` — obramowanie (`--c-neutral-200`)
- `--border-strong` — mocniejsze obramowanie (`--c-neutral-400`)
- `--accent` — akcent podstawowy (`--c-accent-600`)
- `--accent-hover` — akcent w stanie hover (`--c-accent-700`)
- `--accent-active` — akcent w stanie active (`--c-accent-800`)
- `--on-accent` — treść na akcencie (`--c-neutral-0`)
- `--focus-ring` — obwódka fokusu (`--c-accent-500`)
- `--danger` — kolor błędu
- `--danger-surface` — tło komunikatu błędu
- `--success` — kolor sukcesu (`--c-accent-600`)
- `--success-surface` — tło komunikatu sukcesu (`--c-accent-50`)

### Aliasy zgodnościowe

- `--muted` → `--text-muted`
- `--surface-alt` → `--surface-sunken`
- `--error-bg` → `--danger-surface`
- `--error-border` → `--danger`
- `--error-text` → `--danger`
- `--ok-bg` → `--success-surface`
- `--ok-border` → `--success`
- `--focus` → `--focus-ring`

## Odstępy — siatka 4/8

| Token | Wartość |
| --- | --- |
| `--space-1` | `4px` |
| `--space-2` | `8px` |
| `--space-3` | `16px` |
| `--space-4` | `24px` |
| `--space-5` | `32px` |
| `--space-6` | `48px` |
| `--space-7` | `64px` |

## Promienie — według roli

- `--radius-control` — `4px`: pola, przyciski, komunikaty.
- `--radius-card` — `8px`: panele i sekcje wyników.
- `--radius-pill` — `999px`: elementy w pełni zaokrąglone.

## Cienie

Przesunięte wyłącznie w dół, bez poświaty (`0 0`).

- `--shadow-raised` — `0 4px 8px -2px rgba(18, 26, 22, 0.10)`
- `--shadow-overlay` — `0 12px 24px -6px rgba(18, 26, 22, 0.16)`

## Hierarchia typograficzna

- Jeden nagłówek `h1` na stronę; rozmiar większy, interlinia ciaśniejsza, ujemny tracking.
- `h2` dzieli sekcje, `h3` grupuje treść wewnątrz sekcji.
- Etykiety pól pogrubione; podpowiedzi mniejsze i w kolorze `--text-muted`.
- Nadtytuł `.step` bez wielkich liter i bez rozstrzelenia — wyróżnia się wagą, nie transformacją.
- Długość wiersza ograniczona szerokością kolumny (max 880px).

## Tryb ciemny

`@media (prefers-color-scheme: dark)` nadpisuje rampy neutrali i akcentu oraz tokeny semantyczne. Tło ciemne ma jasność poniżej 15%, akcent pozostaje czytelny, a cienie nie tworzą poświaty.

## Zakazy

- Bez `text-transform: uppercase` i rozstrzelonych nadtytułów.
- Bez fioletu, indygo i purpury w palecie.
- Bez `blur()`, `backdrop-filter`, `bg-clip-text` i poświat `0 0`.
- Bez literalnych `border-radius` — tylko `var(--radius-*)`.
- Bez kolorów spoza tokenów w regułach.
