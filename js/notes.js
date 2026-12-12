// Notizen-Modul: aufgebaut wie Apple Notizen. Links die Liste, rechts die offene Notiz.
// Die erste Zeile ist der Titel. Projekt-Notizen sind dieselben Einträge wie im Kommentarbereich des Projekts.
import { icon } from "./icons.js";
import { db, insert, update, remove, restore } from "./data.js";
import { $, esc, state, today, addDays, niceDate, toast } from "./core.js";
import { colorHex } from "./modules.js";

const ui = { filter: "alle", project: "", q: "" };
const timers = {};

/* ---------- Hilfen ---------- */
const projectOf = (n) => db.projects.find((p) => p.id === n.project_id) || null;
const catColor = (p) => colorHex((state.settings.projectCategories.find((c) => c.key === p?.category) || {}).color || "weiss");
export function titleOf(n) {
  if (n.title) return n.title;
  const first = (n.body || "").split("\n").find((l) => l.trim());
  return first ? first.trim().slice(0, 80) : "Neue Notiz";
}
function previewOf(n) {
  const lines = (n.body || "").split("\n").map((l) => l.trim()).filter(Boolean);
  return (n.title ? lines : lines.slice(1)).join(" ").slice(0, 120);
}
const day = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const timeOf = (iso) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
function when(iso) { const d = day(iso); return d === today() ? timeOf(iso) : niceDate(d); }

function filtered() {
  const q = ui.q.trim().toLowerCase();
  return db.notes
    .filter((n) => (ui.filter === "frei" ? !n.project_id : ui.filter === "projekte" ? !!n.project_id && (!ui.project || n.project_id === ui.project) : true))
    .filter((n) => !q || (n.body || "").toLowerCase().includes(q) || (n.title || "").toLowerCase().includes(q) || (projectOf(n)?.name || "").toLowerCase().includes(q))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

/* ---------- Liste ---------- */
function listHtml(openId) {
  const list = filtered();
  if (!list.length) return `<p class="tempty">${ui.q ? "Nichts gefunden." : ui.filter === "frei" ? "Keine freien Notizen." : ui.filter === "projekte" ? "Keine Projekt-Notizen." : "Noch keine Notizen. Mit + eine neue anlegen."}</p>`;
  const t = today(), y = addDays(t, -1), w = addDays(t, -7), m = addDays(t, -30);
  const groups = [["Heute", (d) => d === t], ["Gestern", (d) => d === y], ["Letzte 7 Tage", (d) => d >= w && d < y], ["Letzte 30 Tage", (d) => d >= m && d < w], ["Älter", (d) => d < m]];
  return groups.map(([label, f]) => {
    const l = list.filter((n) => f(day(n.updated_at)));
    if (!l.length) return "";
    return `<section class="ngroup"><h3 class="label">${label}</h3><ul>${l.map((n) => {
      const p = projectOf(n);
      return `<li><a href="#/notizen/${n.id}" class="nitem ${n.id === openId ? "open" : ""}" ${n.id === openId ? 'aria-current="true"' : ""}>
        <span class="ntitle">${esc(titleOf(n))}</span>
        <span class="nline"><span class="mono">${when(n.updated_at)}</span>${esc(previewOf(n)) || '<span class="muted">Kein weiterer Text</span>'}</span>
        ${p ? `<span class="nproj"><i style="background:${catColor(p)}"></i>${esc(p.name)}</span>` : ""}
      </a></li>`;
    }).join("")}</ul></section>`;
  }).join("");
}

/* ---------- Offene Notiz ---------- */
function editorHtml(n) {
  if (!n) return `<div class="nempty">${icon("notes")}<p>Wähle links eine Notiz oder lege eine neue an.</p><button type="button" class="btn pri" data-act="note-new">${icon("plus")}Neue Notiz</button></div>`;
  const projs = [...db.projects].sort((a, b) => a.name.localeCompare(b.name, "de"));
  const created = new Date(n.created_at), updated = new Date(n.updated_at);
  const fmt = (d) => `${niceDate(day(d.toISOString()))} · ${timeOf(d.toISOString())}`;
  return `<div class="nbar">
      <a href="#/notizen" class="icon-btn nback" aria-label="Zur Liste">${icon("back")}</a>
      <label class="pill-select">${icon("folder")}<select data-act="note-project" aria-label="Projekt"><option value="">Freie Notiz</option>${projs.map((p) => `<option value="${p.id}" ${n.project_id === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
      <span class="sp"></span>
      <button type="button" class="icon-btn" data-act="note-new" aria-label="Neue Notiz">${icon("edit")}</button>
      <button type="button" class="icon-btn" data-act="note-delete" data-id="${n.id}" aria-label="Notiz löschen">${icon("trash")}</button>
    </div>
    <p class="nmeta mono">Erstellt ${fmt(created)}${Math.abs(updated - created) > 60000 ? ` · geändert ${fmt(updated)}` : ""}</p>
    <textarea class="nbody" data-note-body="${n.id}" placeholder="Erste Zeile wird der Titel …" aria-label="Notiz">${esc(n.body || "")}</textarea>`;
}

export function view(sub) {
  if (!db.loaded) return `<p class="tempty">Lädt …</p>`;
  const open = sub ? db.notes.find((n) => n.id === sub) : null;
  const projs = [...db.projects].filter((p) => db.notes.some((n) => n.project_id === p.id)).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const chip = (k, l, c) => `<button type="button" class="fchip" data-act="note-filter" data-f="${k}" aria-pressed="${ui.filter === k}">${l}${c ? `<span>${c}</span>` : ""}</button>`;
  return `<header class="mod-head nhead"><span class="ti">${icon("notes")}</span><div><h1>Notizen</h1></div>
      <button type="button" class="btn pri nnew" data-act="note-new">${icon("plus")}Neue Notiz</button></header>
    <div class="nlayout ${open ? "has-open" : ""}">
      <aside class="nside glass">
        <label class="nsearch"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0"/><path d="M21 21l-6 -6"/></svg>
          <input type="search" data-act="note-search" value="${esc(ui.q)}" placeholder="Suchen" aria-label="Notizen durchsuchen"></label>
        <div class="fchips">${chip("alle", "Alle", db.notes.length)}${chip("frei", "Frei", db.notes.filter((n) => !n.project_id).length)}${chip("projekte", "Projekte", db.notes.filter((n) => n.project_id).length)}</div>
        ${ui.filter === "projekte" && projs.length ? `<label class="pill-select nproj-filter">${icon("folder")}<select data-act="note-projfilter" aria-label="Nach Projekt filtern"><option value="">Alle Projekte</option>${projs.map((p) => `<option value="${p.id}" ${ui.project === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>` : ""}
        <div class="nlist" id="note-list">${listHtml(sub)}</div>
      </aside>
      <section class="neditor glass">${editorHtml(open)}</section>
    </div>`;
}

/* ---------- Beim Tippen nur die Liste auffrischen ---------- */
export const isEditing = () => document.activeElement?.matches?.("[data-note-body]") || document.activeElement?.matches?.('[data-act="note-search"]');
export function refreshList(sub) { const el = $("#note-list"); if (el) el.innerHTML = listHtml(sub); }

/* ---------- Ereignisse ---------- */
export async function newNote() {
  const project_id = ui.filter === "projekte" && ui.project ? ui.project : null;
  const n = await insert("notes", { project_id, title: null, body: "" });
  if (n) { location.hash = `#/notizen/${n.id}`; setTimeout(() => $("[data-note-body]")?.focus(), 30); }
}
export async function onClick(b, sub) {
  const act = b.dataset.act;
  if (act === "note-new") { await newNote(); return; }
  if (act === "note-filter") { ui.filter = b.dataset.f; if (ui.filter !== "projekte") ui.project = ""; return "render"; }
  if (act === "note-delete") {
    const row = await remove("notes", b.dataset.id);
    location.hash = "#/notizen";
    if (row) toast("Notiz gelöscht", { label: "Rückgängig", run: async () => { await restore("notes", row); location.hash = `#/notizen/${row.id}`; } });
  }
}
export async function onChange(el, sub) {
  if (el.dataset.act === "note-project") { await update("notes", sub, { project_id: el.value || null }); return "render"; }
  if (el.dataset.act === "note-projfilter") { ui.project = el.value; return "render"; }
}
export function onInput(el, sub) {
  if (el.dataset.act === "note-search") { ui.q = el.value; refreshList(sub); return true; }
  if (el.dataset.noteBody) {
    const id = el.dataset.noteBody, v = el.value;
    clearTimeout(timers[id]);
    timers[id] = setTimeout(() => update("notes", id, { body: v }), 500);
    return true;
  }
}
/** Beim Verlassen einer Notiz: Ausstehendes speichern, leere Notizen verwerfen (wie Apple Notizen). */
export async function onLeave(prevId) {
  if (!prevId) return;
  const el = document.querySelector(`[data-note-body="${prevId}"]`);
  if (el && timers[prevId]) { clearTimeout(timers[prevId]); delete timers[prevId]; await update("notes", prevId, { body: el.value }); }
  const n = db.notes.find((x) => x.id === prevId);
  if (n && !(n.body || "").trim() && !n.title) await remove("notes", prevId);
}
