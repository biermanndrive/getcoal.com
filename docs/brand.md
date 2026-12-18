# Marke coal im Hub

Quelle der Wahrheit ist das Design System „coal“ (claude.ai-Artifact). Diese Seite hält fest, wie der Hub es umsetzt und wo er bewusst abweicht.

## Namen und Stimme

- Slogan: „fuel what matters.“, immer klein und mit Punkt.
- Im Fließtext „coal“ klein, ohne orangen Punkt. Der Punkt gehört nur zur Wortmarke „COAL.“.
- Produktnamen: „coal“ plus ein schlichtes Wort, im Hub „coal Hub“.
- Ton: kurz, direkt, ruhig. Feuer und Brennstoff sind die einzige Metapher, sparsam eingesetzt.

## Zeichen

- Facettierter Kohlebrocken, zehn Flächen in vier Grautönen, Orange nur von rechts unten (`brand/coal-mark.svg`, `js/logo.js`).
- Mindesthöhe 20 px. Unter 32 px darf der Schein entfallen.
- Nicht umfärben, nicht umranden, keine Lücken zwischen den Flächen, kein Schatten.

## Farbe

- Anthrazit trägt, Grautöne halten die Form, ein Orange (#FF6A1F) ist das Feuer. Orange-Text nur auf Anthrazit oder `--grey-800`.
- Namen im CSS wie im Design System: `--surface`, `--surface-raised`, `--border`, `--ink`, `--ink-muted`, `--on-orange`. Kurznamen des Codes (`--coal`, `--ink-2`, `--accent-ink`) sind Aliase darauf.
- `--ink-3` ist die dritte Textstufe und aus `--grey-300` und Anthrazit abgeleitet, kein eigener Ton.
- Zustände: `--danger`, `--danger-text`, `--warn`, `--ok`.

## Schrift, Form, Symbole

- Outfit für Text und Zahlen, Geist Mono für Labels und Daten (Großbuchstaben, Sperrung 0,08 em).
- Radien 8 / 14 / 24 / Pille, Abstände im 4-px-Raster (`--space-*`). Keine Schlagschatten.
- Symbole: Tabler, Linie 1,5 px, runde Enden.

## Bewusste Abweichungen vom Design System

- **Liquid Glass** statt flacher Flächen: Der Hub legt Glas über die Glut. Das Design System kennt nur Ton und 1-px-Linie.
- **Modulfarben:** Jedes Modul hat einen Akzent aus der Palette in `js/modules.js`. Im Design System gibt es nur ein Orange.
- **Nur dunkel:** Das helle Thema des Design Systems ist für Dokumente und Druck und im Hub nicht gebaut.
