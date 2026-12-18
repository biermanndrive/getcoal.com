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

- Outfit für Text und Zahlen, Geist Mono für Labels und Daten (Satzschreibung, keine Sperrung).
- Radien 8 / 14 / 24 / Pille, Abstände im 4-px-Raster (`--space-*`). Keine Schlagschatten.
- Symbole: Tabler, Linie 1,5 px, runde Enden.

## Bewusste Abweichungen vom Design System

- **Ein Akzent (seit 0.9.0):** Der Hub nutzt nur Orange. Modulfarben und Glas sind entfernt. Farbe tragen sonst nur Inhalte mit Bedeutung: Projekt-Kategorien, Kalender-Termine, Zustände.
- **Orange-Stufen:** `--heat-0 … --heat-4` mischen Orange in Anthrazit. Sie färben das Glut-Raster und die Flächen der Diagramme. Verläufe sind nur innerhalb von Orange erlaubt (z. B. die Habits-Karte, die Fläche unter der Linie).
- **Karten:** leichter Ton-Verlauf von Grau-800 nach Anthrazit, 1-px-Linie, Radius 24, kein Blur, keine Schlagschatten.
- **Glut:** ein großes, weiches Licht von oben rechts im Hintergrund, dazu im Zeichen und auf `/start`. Immer nur von einer Seite.
- **Rahmen:** Seitenleiste 264 px (unter 1000 px nur Symbole, auf dem Handy die Kopfzeile), Inhalt in voller Breite bis 1760 px.
- **Signatur:** der orange Punkt der Wortmarke als „jetzt“-Markierung (aktiver Navigationspunkt).
- **Nur dunkel:** Das helle Thema des Design Systems ist für Dokumente und Druck und im Hub nicht gebaut.
