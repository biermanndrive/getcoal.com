# coal Hub (getcoal.com)

Zentrale Web-App (PWA) des Productivity Systems: Kalender, To-dos, Habit Tracker, Projekte, Notizen; später Fitness & Gesundheit und Finanzen.

- Spezifikation: claude.ai-Projekt „Productivity System“, Dokument `claude/hub-app-spezifikation.md`. Vor Änderungen dort nachlesen; Entscheidungen dort nachtragen.
- Backend: Supabase-Projekt „Productivity System“ (`cibarhkraojppeswxyam`, eu-central-1). Login wie die Gym-App (E-Mail + Passwort). Jede Tabelle mit Row Level Security (nur eigene Zeilen).
- Kein Build-Schritt: reines HTML/CSS/JS (ES-Module). Bibliotheken und Schrift liegen in `vendor/` (supabase-js 2.120.0, Outfit). Symbole: Tabler Icons (MIT) in `js/icons.js`.
- Hosting: GitHub Pages aus `main`. Nie Geheimnisse ins Repository (öffentlich). Der Publishable Key in `js/config.js` ist dafür gedacht.
- Lokale Vorschau ohne Anmeldung: `python3 -m http.server` und `http://localhost:8000/?preview` (funktioniert nur auf localhost).
- Bei jeder veröffentlichten Änderung: `APP_VERSION` in `js/config.js` und `CACHE` in `sw.js` erhöhen.
- Design: nach dem Design System „coal“ (claude.ai-Artifact „coal“, Design System): Anthrazit #1B1B1B, Grautöne #2A2A2A/#363636/#474747/#5E5E5E/#A3A3A3/#F5F5F5, Marken-Orange #FF6A1F, Outfit für Text, Geist Mono für Labels/Daten (Großbuchstaben, gesperrt), Radien 8/14/24, keine Schlagschatten, Glut nur von einer Seite. Zeichen: `brand/coal-mark.svg` bzw. `js/logo.js` (Symbol `#coal-mark`), Wortmarke „COAL“ mit gezeichnetem orangem Punkt. Slogan „fuel what matters.“ Dazu Liquid Glass und genau ein Akzent-Farbton pro Modul aus der festen Palette in `js/modules.js`.

## Aufbau
- `index.html` – Einstieg
- `css/app.css` – Stil
- `js/app.js` – Anmeldung, Navigation, Startseite, Einstellungen, Neuzeichnen
- `js/core.js` – Zustand, Supabase-Client, Datum, Rückmeldungen (Toast)
- `js/data.js` – Datenschicht (Laden, Live-Abgleich, optimistisches Schreiben; Vorschau-Daten lokal)
- `js/todos.js` – To-do-Modul (Liste, Filter, Bearbeiten, Wiederholung, Typen in den Einstellungen)
- `js/projects.js` – Projekt-Modul (Graph mit Ziehen/Zoomen/Verbinden, Liste, Board mit Ziehen, Detail mit Zielen, Links, To-dos, Arbeitstagen, Logbuch, Notizen; Kategorien/Status in den Einstellungen)
- `js/notes.js` – Notizen-Modul (wie Apple Notizen: Liste mit Suche und Filtern, Notiz rechts, erste Zeile = Titel, leere Notizen werden verworfen)
- `js/logo.js`, `brand/coal-mark.svg` – Zeichen und Wortmarke
- `js/modules.js` – Module, Farbpalette, Standard-Einstellungen
- `sw.js`, `manifest.webmanifest`, `icons/` – installierbare App

## Datenbank
- `hub_settings` (user_id, data jsonb, updated_at) – Modulfarben, Glas-Helligkeit, projectCategories [{key,name,color}], projectStatuses [{key,name,kind}]
- `projects` – name, category (Key), status (Key), next_step, summary (= Grundablauf), links jsonb [{type,title,url}], pos_x/pos_y (Graph), sort
- `project_goals` – project_id, title, target_date, done_at, sort
- `project_edges` – a, b (ungerichtete Verknüpfung, von Hand)
- `project_logs` – project_id, day, text, minutes (ca.), source (claude | github | manuell)
- `notes` – project_id (null = frei), title, body
- `todo_types` – name, kind (projekt | privat | besorgung | erinnerung | eigen), sort
- `todos` – title, type_id (null = Inbox), project_id, mode (tag | termin | frei), day, day_time, deadline_date, deadline_time, priority 0–3, recurrence {freq}, note, done_at; im Realtime-Publikat

## Logbuch-Pflicht für Claude
Nach jeder Arbeitssitzung an einem Projekt trägt Claude eine Zeile in `project_logs` ein (source = 'claude', minutes = geschätzt aus den Uhrzeiten der Nachrichten, Pausen über ca. 30 min abgezogen) und aktualisiert bei Bedarf `projects.next_step` und erledigte `project_goals`.
