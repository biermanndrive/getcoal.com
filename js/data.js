// Datenschicht: hält Projekte, To-do-Typen und To-dos im Speicher und gleicht sie mit Supabase ab.
// In der lokalen Vorschau (?preview auf localhost) liegen die Daten nur im Browser.
import { sb, PREVIEW, state, toast, today, addDays } from "./core.js";

export const db = { projects: [], todoTypes: [], todos: [], projectGoals: [], projectEdges: [], projectLogs: [], notes: [],
  calendars: [], events: [], todoEventLinks: [], syncState: null,
  habits: [], habitMonths: [], habitDays: [], habitChecks: [], loaded: false };
const listeners = new Set();
export const onData = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());
// Viele Live-Meldungen kurz hintereinander (z. B. nach einem Abgleich) nur einmal zeichnen
let emitT = null;
const emitSoon = () => { clearTimeout(emitT); emitT = setTimeout(emit, 120); };

const TABLES = { projects: "projects", todoTypes: "todo_types", todos: "todos", projectGoals: "project_goals", projectEdges: "project_edges", projectLogs: "project_logs", notes: "notes",
  calendars: "calendars", events: "events", todoEventLinks: "todo_event_links",
  habits: "habits", habitMonths: "habit_months", habitDays: "habit_days", habitChecks: "habit_checks" };
const LIVE = ["projects", "todos", "projectGoals", "projectEdges", "projectLogs", "notes", "calendars", "events", "todoEventLinks",
  "habits", "habitMonths", "habitDays", "habitChecks"];
export const EVENT_WINDOW = { from: -60, to: 400 }; // Tage um heute, wie der Abgleich
const uuid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();

/* ---------- Vorschau-Daten (nur lokal) ---------- */
const PREVIEW_KEY = "coal-hub-preview-data";
function previewSeed() {
  const t = (name, kind, sort) => ({ id: uuid(), name, kind, sort });
  const types = [t("Projekt", "projekt", 1), t("Privat", "privat", 2), t("Besorgung", "besorgung", 3), t("Erinnerung", "erinnerung", 4)];
  const p = (name, category, status, sort) => ({ id: uuid(), name, category, status, sort });
  const projects = [p("Gym-App", "software", "aktiv", 1), p("Better Chrome", "software", "aktiv", 2), p("Habit Tracker", "software", "geplant", 3),
    p("Marskolonie", "content", "idee", 4), p("coal", "business", "aktiv", 5), p("biermann", "business", "aktiv", 6), p("coal Hub", "software", "aktiv", 7)];
  const T = today();
  const td = (title, o = {}) => ({ id: uuid(), title, type_id: null, project_id: null, mode: "frei", day: null, day_time: null, deadline_date: null, deadline_time: null,
    priority: 0, recurrence: null, note: null, done_at: null, sort: 0, created_at: nowIso(), updated_at: nowIso(), ...o });
  const todos = [
    td("Übungsliste für die Gym-App sammeln", { type_id: types[0].id, project_id: projects[0].id, mode: "tag", day: T, priority: 2 }),
    td("Hausarbeit Gliederung abgeben", { type_id: types[1].id, deadline_date: addDays(T, 2), priority: 3 }),
    td("Miete überweisen", { type_id: types[3].id, mode: "tag", day: T, day_time: "18:00:00" }),
    td("Zahnpasta", { type_id: types[2].id }),
    td("Haferflocken", { type_id: types[2].id }),
    td("Brandbook: Farbwerte festlegen", { type_id: types[0].id, project_id: projects[4].id, mode: "tag", day: addDays(T, -1) }),
    td("Idee: Kanal-Intro skizzieren", {}),
    td("Wochenplanung", { type_id: types[1].id, mode: "tag", day: addDays(T, 1), recurrence: { freq: "weekly", interval: 1 } }),
  ];
  const id = (n) => projects.find((x) => x.name === n).id;
  const e = (a, b) => ({ id: uuid(), a: id(a), b: id(b) });
  const projectEdges = [e("Gym-App", "coal"), e("Gym-App", "Habit Tracker"), e("Better Chrome", "coal"), e("Habit Tracker", "coal"), e("Marskolonie", "biermann"), e("coal", "biermann"), e("coal Hub", "coal")];
  Object.assign(projects[6], { summary: "Zentrale Web-App des Productivity Systems. Planung → Grundgerüst → Module nacheinander → Version 1.", next_step: "Projekt-Modul fertigstellen", links: [{ type: "github", title: "getcoal.com", url: "https://github.com/biermanndrive/getcoal.com" }] });
  const g = (pid, title, o = {}) => ({ id: uuid(), project_id: id(pid), title, target_date: null, done_at: null, sort: 0, created_at: nowIso(), ...o });
  const projectGoals = [g("coal Hub", "Spezifikation fertig", { done_at: nowIso(), sort: 1 }), g("coal Hub", "To-dos nutzbar", { done_at: nowIso(), sort: 2 }), g("coal Hub", "Projekte nutzbar", { sort: 3 }), g("coal Hub", "Version 1", { target_date: addDays(T, 30), sort: 4 })];
  const l = (pid, day, text, minutes, source) => ({ id: uuid(), project_id: id(pid), day, text, minutes, source, created_at: nowIso() });
  const projectLogs = [l("coal Hub", addDays(T, -1), "Gesamtstruktur und Spezifikation geplant", 90, "claude"), l("coal Hub", T, "Grundgerüst, To-do-Modul und Marke umgesetzt", 120, "claude"), l("Gym-App", addDays(T, -2), "Design-Vorschau erstellt", 60, "claude")];
  const notes = [{ id: uuid(), project_id: id("coal Hub"), title: null, body: "Logo und Farben kommen aus dem Design System „coal“.", created_at: nowIso(), updated_at: nowIso() }];
  const cal = (name, color, sort, is_system = false) => ({ id: uuid(), name, color, sort, visible: true, is_system, href: null });
  const calendars = [cal("Privat", "#4CB3F4", 1), cal("Arbeit", "#F2F1EC", 2), cal("Uni", "#9F6CF2", 3), cal("BVB", "#F4C53A", 4), cal("System", "#FF6A1F", 5, true)];
  const at = (d, h, m = 0) => { const x = new Date(d + "T00:00:00"); x.setHours(h, m, 0, 0); return x.toISOString(); };
  const ev = (c, title, day, h1, m1, h2, m2, o = {}) => ({ id: uuid(), calendar_id: calendars[c].id, uid: uuid(), instance: "", title, location: null, notes: null,
    all_day: false, start_at: at(day, h1, m1), end_at: at(day, h2, m2), start_date: null, end_date: null, recurring: false, dirty: false, deleted: false, created_at: nowIso(), updated_at: nowIso(), ...o });
  const events = [
    ev(1, "Arbeit", T, 7, 30, 16, 0, { recurring: true }),
    ev(4, "Gym-App: Übungsliste", T, 17, 0, 18, 0),
    ev(3, "BVB – Heimspiel", addDays(T, 2), 18, 30, 20, 30, { location: "Signal Iduna Park" }),
    ev(2, "Vorlesung Marketing", addDays(T, 1), 9, 0, 12, 15, { location: "FOM" }),
    ev(2, "Vorlesung Statistik", addDays(T, 1), 13, 0, 16, 15, { location: "FOM" }),
    ev(0, "Zahnarzt", addDays(T, 3), 10, 0, 10, 45),
    ev(0, "Urlaub", addDays(T, 9), 0, 0, 0, 0, { all_day: true, start_at: null, end_at: null, start_date: addDays(T, 9), end_date: addDays(T, 12) }),
    ev(1, "Arbeit", addDays(T, 1), 7, 30, 16, 0, { recurring: true }),
  ];
  // Habit Tracker: Beispiel-Habits mit Haken für diesen und die letzten drei Monate
  const m0 = T.slice(0, 8) + "01";
  const monthAdd = (m, n) => { const [y, mo] = m.split("-").map(Number); const x = new Date(y, mo - 1 + n, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-01`; };
  const startM = monthAdd(m0, -3);
  const hb = (name, sort, quota, start = startM, end = null) => ({ id: uuid(), name, sort, start_month: start, end_month: end, created_at: nowIso(), updated_at: nowIso(), quota });
  const habitsRaw = [hb("Morgenroutine", 1, .95), hb("Gym", 2, .5), hb("Lesen", 3, .6), hb("Kein Handy im Bett", 4, .4), hb("10k Schritte", 5, .55), hb("Wasser 3 l", 6, .7),
    hb("Kalt duschen", 7, .3, startM, monthAdd(m0, -2)), hb("Journal", 8, .65, monthAdd(m0, -1)), hb("Lernen 30 min", 9, .5, monthAdd(m0, -2))];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const habitChecks = [], habitDays = [];
  const lines = ["Training mit neuer Bestzeit", "Langer Tag in der Uni", "BVB gewonnen, Stimmung top", "Ruhiger Tag, viel geschafft", "Mit Freunden essen gewesen", "", "", ""];
  for (let d = startM; d <= T; d = addDays(d, 1)) {
    const m = d.slice(0, 8) + "01";
    for (const h of habitsRaw) if (h.start_month <= m && (!h.end_month || h.end_month >= m) && rnd() < h.quota) habitChecks.push({ id: uuid(), habit_id: h.id, day: d, created_at: nowIso(), updated_at: nowIso() });
    habitDays.push({ id: uuid(), day: d, highlight: lines[Math.floor(rnd() * lines.length)] || null, sleep_score: d === T ? null : Math.round(62 + rnd() * 32), star: rnd() < .08, created_at: nowIso(), updated_at: nowIso() });
  }
  const habits = habitsRaw.map(({ quota, ...h }) => h);
  const habitMonths = [{ id: uuid(), month: m0, highlight: "Gym-App fertig gebaut", goals: [{ text: "12× Gym", done: null }, { text: "Hub Version 1 fertig", done: null }, { text: "Jeden Tag lesen", done: null }], created_at: nowIso(), updated_at: nowIso() },
    { id: uuid(), month: monthAdd(m0, -1), highlight: "Auswärtsspiel in Baku", goals: [{ text: "Morgenroutine jeden Tag", done: true }, { text: "Hausarbeit abgeben", done: true }, { text: "8 Stunden Schlaf", done: false }], created_at: nowIso(), updated_at: nowIso() }];
  return { projects, todoTypes: types, todos, projectGoals, projectEdges, projectLogs, notes, calendars, events, todoEventLinks: [], habits, habitMonths, habitDays, habitChecks };
}
function previewLoad() {
  try { const d = JSON.parse(localStorage.getItem(PREVIEW_KEY) || "null"); if (d && d.projectEdges && d.calendars && d.habits) return d; } catch {}
  const d = previewSeed(); previewSave(d); return d;
}
function previewSave(d = db) {
  try { localStorage.setItem(PREVIEW_KEY, JSON.stringify(Object.fromEntries(Object.keys(TABLES).map((k) => [k, d[k]])))); } catch {}
}

/* ---------- Abgleich mit Apple anstoßen ---------- */
let syncTimer = null, syncing = false;
export const isSyncing = () => syncing;
export function syncCalendar(delay = 1500) {
  if (PREVIEW || !sb || !state.session) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    syncing = true; emit();
    const { data, error } = await sb.functions.invoke("calendar-sync", { body: {} });
    syncing = false;
    if (error) toast("Abgleich mit Apple fehlgeschlagen – Verbindung prüfen.");
    else if (data && !data.ok && data.error !== "not_configured") toast("Apple Kalender: " + data.error);
    emit();
  }, delay);
}

/* ---------- Laden ---------- */
export async function loadAll() {
  if (PREVIEW) { Object.assign(db, previewLoad(), { loaded: true }); emit(); return; }
  if (!sb || !state.session) return;
  const evFrom = addDays(today(), EVENT_WINDOW.from);
  const [p, t, d, g, e, l, n, c, k, ss, ev, hb, hm2, hd, hc] = await Promise.all([
    sb.from("projects").select("*").order("sort"),
    sb.from("todo_types").select("*").order("sort"),
    loadPaged("todos", "created_at", (q) => q.or(`done_at.is.null,done_at.gte.${addDays(today(), -30)}`)),
    sb.from("project_goals").select("*").order("sort"),
    sb.from("project_edges").select("*"),
    loadPaged("project_logs", "day", (q) => q.gte("day", addDays(today(), -400))),
    loadPaged("notes", "created_at"),
    sb.from("calendars").select("*").order("sort"),
    loadPaged("todo_event_links", "created_at"),
    sb.from("calendar_sync_state").select("*").maybeSingle(),
    loadEvents(evFrom),
    sb.from("habits").select("*").order("sort"),
    sb.from("habit_months").select("*").order("month"),
    loadPaged("habit_days", "day"),
    loadPaged("habit_checks", "day"),
  ]);
  if ([p, t, d, g, e, l, n, c, k, ss, ev, hb, hm2, hd, hc].some((r) => r.error)) { toast("Daten konnten nicht geladen werden. Verbindung prüfen."); return; }
  Object.assign(db, { projects: p.data, todoTypes: t.data, todos: d.data, projectGoals: g.data, projectEdges: e.data, projectLogs: l.data, notes: n.data,
    calendars: c.data, todoEventLinks: k.data, syncState: ss.data, events: ev.data,
    habits: hb.data, habitMonths: hm2.data, habitDays: hd.data, habitChecks: hc.data, loaded: true });
  loadedTodoMonths.clear();
  if (!db.todoTypes.length) await seedTypes();
  emit();
}

/** Termine im Zeitraum laden – seitenweise, weil Supabase höchstens 1000 Zeilen je Abfrage liefert. */
async function loadEvents(from) {
  const all = [];
  for (let i = 0; i < 20; i++) {
    const { data, error } = await sb.from("events").select("*")
      .or(`end_at.gte.${from},end_date.gte.${from}`).eq("deleted", false)
      .order("id").range(i * 1000, i * 1000 + 999);
    if (error) return { error };
    all.push(...data);
    if (data.length < 1000) break;
  }
  return { data: all, error: null };
}

/** Tabelle seitenweise laden (Supabase liefert höchstens 1000 Zeilen je Abfrage; sonst fehlen die neuesten). */
async function loadPaged(table, order, filter = (q) => q) {
  const all = [];
  for (let i = 0; i < 50; i++) {
    const { data, error } = await filter(sb.from(table).select("*")).order(order).order("id").range(i * 1000, i * 1000 + 999);
    if (error) return { error };
    all.push(...data);
    if (data.length < 1000) break;
  }
  return { data: all, error: null };
}

/** Für die To-do-Kennzahl älterer Monate: erledigte To-dos dieses Monats nachladen (sonst nur die letzten 30 Tage im Speicher). */
const loadedTodoMonths = new Set();
export async function ensureTodosForMonth(month) {
  if (PREVIEW || !sb || !state.session || loadedTodoMonths.has(month)) return;
  loadedTodoMonths.add(month);
  const [y, mo] = month.split("-").map(Number); const x = new Date(y, mo, 1);
  const end = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-01`;
  const { data, error } = await sb.from("todos").select("*").not("done_at", "is", null)
    .or(`and(day.gte.${month},day.lt.${end}),and(deadline_date.gte.${month},deadline_date.lt.${end})`);
  if (error) { loadedTodoMonths.delete(month); return; }
  let added = 0;
  for (const t of data) if (!db.todos.some((x) => x.id === t.id)) { db.todos.push(t); added++; }
  if (added) emit();
}

async function seedTypes() {
  const rows = [["Projekt", "projekt", 1], ["Privat", "privat", 2], ["Besorgung", "besorgung", 3], ["Erinnerung", "erinnerung", 4]]
    .map(([name, kind, sort]) => ({ id: uuid(), user_id: state.session.user.id, name, kind, sort }));
  const { data, error } = await sb.from("todo_types").insert(rows).select();
  if (!error) db.todoTypes = data;
}

/* ---------- Live-Abgleich zwischen Geräten ---------- */
let channel = null;
export function subscribe() {
  if (PREVIEW || !sb || !state.session || channel) return;
  channel = sb.channel("hub-live");
  for (const key of LIVE) {
    channel.on("postgres_changes", { event: "*", schema: "public", table: TABLES[key] }, (msg) => {
      if (pending.has(msg.new?.id || msg.old?.id)) return; // eigene Änderung, schon eingetragen
      if (msg.eventType === "DELETE") db[key] = db[key].filter((x) => x.id !== msg.old.id);
      else {
        const i = db[key].findIndex((x) => x.id === msg.new.id);
        if (i >= 0) db[key][i] = msg.new; else db[key].push(msg.new);
      }
      emitSoon();
    });
  }
  channel.on("postgres_changes", { event: "*", schema: "public", table: "calendar_sync_state" }, (msg) => { db.syncState = msg.new || null; emit(); });
  channel.subscribe();
}
export function unsubscribe() { if (channel) { sb.removeChannel(channel); channel = null; } }

/* ---------- Schreiben (sofort im Speicher, dann in der Datenbank) ---------- */
const pending = new Set();
async function persist(table, op, row) {
  if (PREVIEW) { previewSave(); return true; }
  pending.add(row.id);
  let res;
  if (op === "insert") res = await sb.from(TABLES[table]).insert({ ...row, user_id: state.session.user.id });
  if (op === "update") { const { id, user_id, created_at, ...rest } = row; res = await sb.from(TABLES[table]).update(rest).eq("id", id); }
  if (op === "delete") res = await sb.from(TABLES[table]).delete().eq("id", row.id);
  setTimeout(() => pending.delete(row.id), 1500);
  if (res.error) { toast("Nicht gespeichert – " + (res.error.message || "Verbindung prüfen")); return false; }
  return true;
}

export async function insert(table, row) {
  const r = { id: uuid(), created_at: nowIso(), updated_at: nowIso(), ...row };
  db[table].push(r); emit();
  const ok = await persist(table, "insert", r);
  if (!ok) { db[table] = db[table].filter((x) => x.id !== r.id); emit(); }
  return ok ? r : null;
}
export async function update(table, id, patch) {
  const i = db[table].findIndex((x) => x.id === id);
  if (i < 0) return;
  const before = db[table][i];
  db[table][i] = { ...before, ...patch, updated_at: nowIso() }; emit();
  const ok = await persist(table, "update", { id, ...patch });
  if (!ok) { const j = db[table].findIndex((x) => x.id === id); if (j >= 0) db[table][j] = before; emit(); } // Index neu suchen: die Liste kann sich inzwischen verschoben haben
}
export async function remove(table, id) {
  const row = db[table].find((x) => x.id === id);
  if (!row) return;
  db[table] = db[table].filter((x) => x.id !== id); emit();
  const ok = await persist(table, "delete", row);
  if (!ok) { db[table].push(row); emit(); }
  return row;
}
export async function restore(table, row) {
  db[table].push(row); emit();
  const { user_id, ...rest } = row;
  await persist(table, "insert", rest);
}
