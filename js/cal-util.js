// Gemeinsame Hilfen für Kalender und To-dos (Termine, Verknüpfungen, Zeiten).
import { db } from "./data.js";
import { ymd, parseYmd, addDays } from "./core.js";

export const FALLBACK_COLOR = "#2CC6B4";
const pad = (n) => String(n).padStart(2, "0");

export const evStart = (e) => (e.all_day ? parseYmd(e.start_date) : new Date(e.start_at));
export const evEnd = (e) => (e.all_day ? parseYmd(e.end_date || addDays(e.start_date, 1)) : new Date(e.end_at || e.start_at));
export const evDay = (e) => (e.all_day ? e.start_date : ymd(new Date(e.start_at)));
export const calOf = (e) => db.calendars.find((c) => c.id === e.calendar_id) || null;
export const calColor = (c) => (c?.color && /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : FALLBACK_COLOR);
export const evColor = (e) => calColor(calOf(e));
export const isVisible = (e) => !e.deleted && (calOf(e)?.visible ?? true);
export const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Termine, die einen Tag berühren (ganztägig oder mit Uhrzeit, auch über Mitternacht). */
export function eventsOn(day, list = db.events) {
  const s = parseYmd(day), en = parseYmd(addDays(day, 1));
  return list.filter((e) => {
    if (!isVisible(e)) return false;
    const a = evStart(e), b = evEnd(e);
    if (+a === +b) return a >= s && a < en;
    return a < en && b > s;
  });
}

export function timeLabel(e, day = null) {
  if (e.all_day) {
    const days = Math.round((evEnd(e) - evStart(e)) / 864e5);
    return days > 1 ? `ganztägig · ${days} Tage` : "ganztägig";
  }
  const a = new Date(e.start_at), b = new Date(e.end_at || e.start_at);
  if (day && ymd(a) !== day && ymd(b) !== day) return "ganztägig";
  const from = day && ymd(a) !== day ? "00:00" : hhmm(a);
  const to = day && ymd(b) !== day ? "24:00" : hhmm(b);
  return `${from}–${to}`;
}

/* ---------- Verknüpfungen To-do ↔ Termin (nur im Hub) ---------- */
export const linksOfTodo = (t) => db.todoEventLinks.filter((l) => l.todo_id === t.id);
export const eventOfLink = (l) => db.events.find((e) => e.uid === l.event_uid && e.instance === l.event_instance && !e.deleted) || null;
export const eventsOfTodo = (t) => linksOfTodo(t).map(eventOfLink).filter(Boolean).sort((a, b) => evStart(a) - evStart(b));
export const todosOfEvent = (e) => {
  const ids = new Set(db.todoEventLinks.filter((l) => l.event_uid === e.uid && l.event_instance === e.instance).map((l) => l.todo_id));
  return db.todos.filter((t) => ids.has(t.id));
};
/** Tag des nächsten verknüpften Termins (oder des letzten, wenn alle vorbei sind). */
export function termDay(t) {
  if (t.mode !== "termin") return null;
  const evs = eventsOfTodo(t);
  if (!evs.length) return null;
  const now = new Date();
  const next = evs.find((e) => evEnd(e) > now) || evs[evs.length - 1];
  return evDay(next);
}
