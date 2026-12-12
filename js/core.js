// Gemeinsame Bausteine: Zustand, Datenbankverbindung, Hilfsfunktionen.
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";
import { DEFAULT_SETTINGS } from "./modules.js";

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Lokale Vorschau ohne Anmeldung – nur auf dem eigenen Rechner (localhost), nie online.
export const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
export const PREVIEW = LOCAL && new URLSearchParams(location.search).has("preview");

export const sb = window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "coal-hub-auth" },
});

export const state = {
  session: null,
  settings: structuredClone(DEFAULT_SETTINGS),
  route: "home",
};

/* ---------- Datum ---------- */
export const WD = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
export const WDS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
export const MON = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
export const MONS = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."];
const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const today = () => ymd(new Date());
export const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 864e5);
export const hm = (t) => (t ? t.slice(0, 5) : "");

/** Kurzes, lesbares Datum relativ zu heute: „Heute“, „Morgen“, „Gestern“, „Fr, 19. Dez.“ */
export function niceDate(s) {
  if (!s) return "";
  const diff = daysBetween(today(), s);
  if (diff === 0) return "Heute";
  if (diff === 1) return "Morgen";
  if (diff === -1) return "Gestern";
  const d = parseYmd(s);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${WDS[d.getDay()]}, ${d.getDate()}. ${MONS[d.getMonth()]}${sameYear ? "" : " " + d.getFullYear()}`;
}

/* ---------- Kurze Rückmeldung unten ---------- */
let toastTimer;
export function toast(text, action) {
  let el = $("#toast");
  if (!el) { el = document.createElement("div"); el.id = "toast"; el.className = "toast glass"; el.setAttribute("role", "status"); document.body.append(el); }
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ""}`;
  if (action) el.querySelector("button").onclick = () => { action.run(); el.classList.remove("show"); };
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), action ? 5000 : 2600);
}
