# coal Hub (getcoal.com)

Zentrale Web-App (PWA) des Productivity Systems: Kalender, To-dos, Habit Tracker, Projekte, Notizen; später Fitness & Gesundheit und Finanzen.

- Spezifikation: claude.ai-Projekt „Productivity System“, Dokument `claude/hub-app-spezifikation.md`. Vor Änderungen dort nachlesen; Entscheidungen dort nachtragen.
- Backend: Supabase-Projekt „Productivity System“ (`cibarhkraojppeswxyam`, eu-central-1). Login wie die Gym-App (E-Mail + Passwort). Jede Tabelle mit Row Level Security (nur eigene Zeilen).
- Kein Build-Schritt: reines HTML/CSS/JS (ES-Module). Bibliotheken und Schrift liegen in `vendor/` (supabase-js 2.120.0, Outfit). Symbole: Tabler Icons (MIT) in `js/icons.js`.
- Hosting: GitHub Pages aus `main`. Nie Geheimnisse ins Repository (öffentlich). Der Publishable Key in `js/config.js` ist dafür gedacht.
- Lokale Vorschau ohne Anmeldung: `python3 -m http.server` und `http://localhost:8000/?preview` (funktioniert nur auf localhost).
- Bei jeder veröffentlichten Änderung: `APP_VERSION` in `js/config.js` und `CACHE` in `sw.js` erhöhen.
- Design: dunkel, coal-Orange als Hub-Farbe, Liquid Glass; genau ein Akzent-Farbton pro Modul aus der festen Palette in `js/modules.js`.

## Aufbau
- `index.html` – Einstieg
- `css/app.css` – Stil
- `js/app.js` – Anmeldung, Navigation, Ansichten, Einstellungen
- `js/modules.js` – Module, Farbpalette, Standard-Einstellungen
- `sw.js`, `manifest.webmanifest`, `icons/` – installierbare App

## Datenbank
- `hub_settings` (user_id, data jsonb, updated_at) – Modulfarben, Glas-Helligkeit
