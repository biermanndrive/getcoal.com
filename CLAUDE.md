# coal Hub (getcoal.com)

Zentrale Web-App (PWA) des Productivity Systems: Kalender, To-dos, Habit Tracker, Projekte, Notizen; später Fitness & Gesundheit und Finanzen.

- Spezifikation: claude.ai-Projekt „Productivity System“, Dokument `claude/hub-app-spezifikation.md`. Vor Änderungen dort nachlesen; Entscheidungen dort nachtragen.
- Backend: Supabase-Projekt „Productivity System“ (`cibarhkraojppeswxyam`, eu-central-1). Login wie die Gym-App (E-Mail + Passwort). Jede Tabelle mit Row Level Security (nur eigene Zeilen).
- Kein Build-Schritt: reines HTML/CSS/JS (ES-Module). Bibliotheken und Schrift liegen in `vendor/` (supabase-js 2.120.0, Outfit). Symbole: Tabler Icons (MIT) in `js/icons.js`.
- Hosting: GitHub Pages aus `main`. Nie Geheimnisse ins Repository (öffentlich). Der Publishable Key in `js/config.js` ist dafür gedacht.
- Lokale Vorschau ohne Anmeldung: `python3 -m http.server` und `http://localhost:8000/?preview` (funktioniert nur auf localhost).
- Bei jeder veröffentlichten Änderung: `APP_VERSION` in `js/config.js` und `CACHE` in `sw.js` erhöhen.
- Design-Regeln (Review 2026-12): Farben nur über Tokens in `:root` (Zustände: `--danger`, `--danger-text`, `--warn`, `--ok`), keine Hex-Literale im CSS. Radien 8/14/24/Pille; Ausnahme 2–4 px für Striche und Marker. Name: „coal Hub“ (Titel, Text), „coal“ (Kurzname), „COAL.“ (Wortmarke).
- Markenregeln und bewusste Abweichungen: `docs/brand.md`.
- Design: nach dem Design System „coal“ (claude.ai-Artifact „coal“, Design System): Anthrazit #1B1B1B, Grautöne #2A2A2A/#363636/#474747/#5E5E5E/#A3A3A3/#F5F5F5, Marken-Orange #FF6A1F, Outfit für Text, Geist Mono für Labels/Daten (Satzschreibung), Radien 8/14/24, keine Schlagschatten, Glut nur von einer Seite. Zeichen: `brand/coal-mark.svg` bzw. `js/logo.js` (Symbol `#coal-mark`), Wortmarke „COAL“ mit gezeichnetem orangem Punkt. Slogan „fuel what matters.“ Seit 0.9.0: genau ein Akzent (Orange), keine Modulfarben, kein Glas; Karten mit leichtem Ton-Verlauf, eine warme Glut von oben rechts, Orange-Stufen (`--heat-*`) für Diagramme und das Glut-Raster; Seitenleiste 264 px, Inhalt in voller Breite.

## Aufbau
- `index.html` – Einstieg
- `start/index.html`, `start/start.css` – öffentliche Startseite unter `/start` (statisch, nutzt `css/app.css`); Vorlage: Canvas „Coal logo“, Artboard Website
- `css/app.css` – Stil
- `js/app.js` – Anmeldung, Seitenleiste, Kopfzeile, Einstellungen, Neuzeichnen
- `js/dash.js` – Startseite als Dashboard: Kennzahlen, 30-Tage-Diagramm, Glut-Raster
- `js/core.js` – Zustand, Supabase-Client, Datum, Rückmeldungen (Toast)
- `js/data.js` – Datenschicht (Laden, Live-Abgleich, optimistisches Schreiben; Vorschau-Daten lokal)
- `js/todos.js` – To-do-Modul (Liste, Filter, Bearbeiten, Wiederholung, Typen in den Einstellungen)
- `js/projects.js` – Projekt-Modul (Graph mit Ziehen/Zoomen/Verbinden, Liste, Board mit Ziehen, Detail mit Zielen, Links, To-dos, Arbeitstagen, Logbuch, Notizen; Kategorien/Status in den Einstellungen)
- `js/calendar.js` – Kalender-Modul (Tag/Woche bzw. 3 Tage am iPhone, Monat, Liste; Termin-Editor; To-do-Ebene; Kalender ein-/ausblenden; „Termine heute“)
- `js/cal-util.js` – gemeinsame Kalender-Hilfen (Termine eines Tages, Zeiten, Verknüpfung To-do ↔ Termin)
- `supabase/functions/calendar-sync/index.ts` – Edge Function: Zwei-Wege-Abgleich mit iCloud (CalDAV). Aufruf aus der App oder per Cron alle 10 Minuten. Bereitstellen über das Supabase-MCP (`deploy_edge_function`, verify_jwt = false, eigene Prüfung).
- `supabase/functions/github-log/index.ts` – Edge Function: Logbuch aus GitHub. Die Action `.github/workflows/hub-logbuch.yml` meldet jeden Push auf main; die Funktion holt die Commits selbst bei GitHub (öffentliche API, optional Secret `GITHUB_TOKEN`) und schreibt pro Projekt und Tag einen Eintrag (source = 'github'). Angenommen werden nur Repositories, die ein Projekt als GitHub-Link hat. Für weitere Repositories dieselbe Workflow-Datei hineinlegen.
- `supabase/functions/reminders/index.ts` – Edge Function: Erinnerungen per Web-Push. Cron jede Minute (`private.run_reminders()`, gleicher Cron-Schlüssel wie der Kalender) schickt offene To-dos vom Typ „Erinnerung“ zur Uhrzeit (Tag + Uhrzeit, sonst Deadline + Uhrzeit, Europe/Berlin; höchstens 30 min verspätet) an alle Geräte – jede nur einmal (`private.push_sent`). Aktionen aus der App: `vapid` (öffentlicher Schlüssel), `test`. VAPID-Schlüssel erzeugt die Funktion selbst (`private.push_vapid`). Verschlüsselung RFC 8291 mit WebCrypto, ohne Bibliothek.
- `js/push.js` – Einstellungen „Benachrichtigungen“: pro Gerät einschalten/ausschalten, Probe senden, Geräte entfernen. Am iPhone nur in der installierten App (Home-Bildschirm). `sw.js` zeigt die Nachrichten und öffnet beim Antippen den Hub.
- `js/habits.js` – Habit Tracker (Monatsseite mit Tageszeilen, Stern per langem Drücken, To-do-Kennzahl, Habit-Matrix bis 12, Schlafscore-Graph; Heute zum Eintragen; Statistik mit „etabliert“ und besten Tagen; Leiste unten Home/Heute/Statistik)
- `js/notes.js` – Notizen-Modul (wie Apple Notizen: Liste mit Suche und Filtern, Notiz rechts, erste Zeile = Titel, leere Notizen werden verworfen)
- `js/logo.js`, `brand/coal-mark.svg` – Zeichen und Wortmarke
- `js/modules.js` – Module, Farbpalette, Standard-Einstellungen
- `sw.js`, `manifest.webmanifest`, `icons/` – installierbare App

## Datenbank
- `hub_settings` (user_id, data jsonb, updated_at) – projectCategories (Modulfarben und Glas-Helligkeit sind seit 0.8.0 ohne Wirkung) [{key,name,color}], projectStatuses [{key,name,kind}]
- `projects` – name, category (Key), status (Key), next_step, summary (= Grundablauf), links jsonb [{type,title,url}], pos_x/pos_y (Graph), sort
- `project_goals` – project_id, title, target_date, done_at, sort
- `project_edges` – a, b (ungerichtete Verknüpfung, von Hand)
- `project_logs` – project_id, day, text, minutes (ca.), source (claude | github | manuell)
- `notes` – project_id (null = frei), title, body
- `todo_types` – name, kind (projekt | privat | besorgung | erinnerung | eigen), sort
- `calendars` – href (CalDAV), name, color, visible (nur im Hub), is_system („System“ = Ziel für neue Termine), ctag, sort
- `events` – calendar_id, href, uid, instance ('' oder RECURRENCE-ID der Wiederholung), etag, title, location, notes, all_day, start_at/end_at (mit Uhrzeit), start_date/end_date (ganztägig, Ende exklusiv), recurring (im Hub nur lesen), dirty (muss nach Apple), deleted (soll in Apple gelöscht werden), synced_at
- `todo_event_links` – todo_id, event_uid, event_instance (nur im Hub)
- `calendar_sync_state` – last_run, last_ok, last_error ('not_configured' = Apple-Zugang fehlt), pushed, pulled (nur lesbar)
- `private.calendar_owner` – das eine mit Apple verbundene Konto und der Cron-Schlüssel; nur über `public.calendar_owner()` (service_role). Cron-Job `calendar-sync` (pg_cron, */10) ruft `private.run_calendar_sync()` → pg_net → Edge Function.
- Secrets der Edge Function: `APPLE_ID`, `APPLE_APP_PASSWORD` (app-spezifisches Passwort). Trägt nur der Nutzer selbst im Supabase-Dashboard ein.
- `habits` – name, start_month, end_month (null = läuft; Entfernen setzt das Ende auf den Vormonat), sort
- `habit_months` – month (1. des Monats), highlight, goals jsonb [{text, done: true|false|null}] (3 Monatsziele)
- `habit_days` – day, highlight, sleep_score 0–100, star (höchstens 5 pro Monat, in der App geprüft)
- `habit_checks` – habit_id, day (Zeile = abgehakt)
- `push_subscriptions` – endpoint (eindeutig), p256dh, auth, device, last_ok
- `todos` – title, type_id (null = Inbox), project_id, mode (tag | termin | frei), day, day_time, deadline_date, deadline_time, priority 0–3, recurrence {freq}, note, done_at; im Realtime-Publikat

## Termine durch Claude
Termine für den Nutzer legt Claude nur nach Rückfrage im Chat an oder ändert sie (in `events` mit dirty = true, Kalender „System“); der nächste Abgleich schreibt sie nach Apple.

## Logbuch-Pflicht für Claude
Nach jeder Arbeitssitzung an einem Projekt trägt Claude eine Zeile in `project_logs` ein (source = 'claude', minutes = geschätzt aus den Uhrzeiten der Nachrichten, Pausen über ca. 30 min abgezogen) und aktualisiert bei Bedarf `projects.next_step` und erledigte `project_goals`.


## Agent skills

### Issue tracker

Issues liegen als GitHub Issues (`gh`-CLI). Siehe `docs/agents/issue-tracker.md`.

### Triage labels

Standard-Labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). Siehe `docs/agents/triage-labels.md`.

### Domain docs

Single-Context: ein `GLOSSARY.md` und `docs/adr/` im Root. Siehe `docs/agents/domain.md`.
