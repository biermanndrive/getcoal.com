// Datenschicht: hält Projekte, To-do-Typen und To-dos im Speicher und gleicht sie mit Supabase ab.
// In der lokalen Vorschau (?preview auf localhost) liegen die Daten nur im Browser.
import { sb, PREVIEW, state, toast, today, addDays } from "./core.js";

export const db = { projects: [], todoTypes: [], todos: [], projectGoals: [], projectEdges: [], projectLogs: [], notes: [], loaded: false };
const listeners = new Set();
export const onData = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());

const TABLES = { projects: "projects", todoTypes: "todo_types", todos: "todos", projectGoals: "project_goals", projectEdges: "project_edges", projectLogs: "project_logs", notes: "notes" };
const LIVE = ["projects", "todos", "projectGoals", "projectEdges", "projectLogs", "notes"];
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
  return { projects, todoTypes: types, todos, projectGoals, projectEdges, projectLogs, notes };
}
function previewLoad() {
  try { const d = JSON.parse(localStorage.getItem(PREVIEW_KEY) || "null"); if (d && d.projectEdges) return d; } catch {}
  const d = previewSeed(); previewSave(d); return d;
}
function previewSave(d = db) {
  try { localStorage.setItem(PREVIEW_KEY, JSON.stringify(Object.fromEntries(Object.keys(TABLES).map((k) => [k, d[k]])))); } catch {}
}

/* ---------- Laden ---------- */
export async function loadAll() {
  if (PREVIEW) { Object.assign(db, previewLoad(), { loaded: true }); emit(); return; }
  if (!sb || !state.session) return;
  const [p, t, d, g, e, l, n] = await Promise.all([
    sb.from("projects").select("*").order("sort"),
    sb.from("todo_types").select("*").order("sort"),
    sb.from("todos").select("*").or(`done_at.is.null,done_at.gte.${addDays(today(), -30)}`).order("created_at"),
    sb.from("project_goals").select("*").order("sort"),
    sb.from("project_edges").select("*"),
    sb.from("project_logs").select("*").gte("day", addDays(today(), -400)).order("day"),
    sb.from("notes").select("*").order("created_at"),
  ]);
  if ([p, t, d, g, e, l, n].some((r) => r.error)) { toast("Daten konnten nicht geladen werden. Verbindung prüfen."); return; }
  Object.assign(db, { projects: p.data, todoTypes: t.data, todos: d.data, projectGoals: g.data, projectEdges: e.data, projectLogs: l.data, notes: n.data, loaded: true });
  if (!db.todoTypes.length) await seedTypes();
  emit();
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
      emit();
    });
  }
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
  if (!ok) { db[table][i] = before; emit(); }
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
