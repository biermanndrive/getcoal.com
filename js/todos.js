// To-do-Modul: eine gemeinsame Liste für Projekt-To-dos, Privates, Besorgungen und Erinnerungen.
import { icon } from "./icons.js";
import { db, insert, update, remove, restore } from "./data.js";
import { $, esc, today, addDays, parseYmd, ymd, niceDate, hm, toast, WDS } from "./core.js";
import { termDay, eventsOfTodo, linksOfTodo, eventOfLink, evStart, evEnd, evDay, evColor, timeLabel, isVisible } from "./cal-util.js";

/* ---------- Zustand der Ansicht ---------- */
const ui = { filter: "alle", sort: "datum" };
const PRIO = ["Keine", "Niedrig", "Mittel", "Hoch"];
const RECUR = [
  ["", "Keine"], ["daily", "Täglich"], ["weekdays", "Werktags (Mo–Fr)"], ["weekly", "Wöchentlich"],
  ["biweekly", "Alle 2 Wochen"], ["monthly", "Monatlich"],
];

/* ---------- Hilfen ---------- */
const typeOf = (t) => db.todoTypes.find((x) => x.id === t.type_id) || null;
const kindOf = (t) => typeOf(t)?.kind || null;
const projectOf = (t) => db.projects.find((p) => p.id === t.project_id) || null;
const typeByKind = (k) => db.todoTypes.find((x) => x.kind === k);
const sortedTypes = () => [...db.todoTypes].sort((a, b) => a.sort - b.sort);
const open = () => db.todos.filter((t) => !t.done_at);

/** Datum, an dem das To-do „dran“ ist: Tag (bei Tag-To-dos), nächster verknüpfter Termin oder Deadline – das frühere. */
export function dueOf(t) {
  const ds = [t.mode === "tag" ? t.day : null, termDay(t), t.deadline_date].filter(Boolean).sort();
  return ds[0] || null;
}
export const isOverdue = (t) => !t.done_at && !!dueOf(t) && dueOf(t) < today();
export const isToday = (t) => !t.done_at && ((t.mode === "tag" && t.day === today()) || termDay(t) === today() || t.deadline_date === today());

function sortList(list) {
  const due = (t) => dueOf(t) || "9999-99-99";
  const time = (t) => (t.mode === "tag" && t.day_time) || t.deadline_time || "99";
  const byDue = (a, b) => due(a).localeCompare(due(b)) || time(a).localeCompare(time(b)) || b.priority - a.priority || a.created_at.localeCompare(b.created_at);
  if (ui.sort === "prio") return list.sort((a, b) => b.priority - a.priority || byDue(a, b));
  if (ui.sort === "projekt") return list.sort((a, b) => (projectOf(a)?.name || "~").localeCompare(projectOf(b)?.name || "~", "de") || byDue(a, b));
  return list.sort(byDue);
}

/* ---------- Wiederholung ---------- */
function addMonths(s, n) { const d = parseYmd(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return ymd(d); }
function nextDate(s, freq) {
  if (freq === "daily") return addDays(s, 1);
  if (freq === "weekly") return addDays(s, 7);
  if (freq === "biweekly") return addDays(s, 14);
  if (freq === "monthly") return addMonths(s, 1);
  if (freq === "weekdays") { let n = addDays(s, 1); while ([0, 6].includes(parseYmd(n).getDay())) n = addDays(n, 1); return n; }
  return null;
}
function nextOccurrence(t) {
  const freq = t.recurrence?.freq;
  const base = (t.mode === "tag" && t.day) || t.deadline_date;
  if (!freq || !base) return null;
  const nb = nextDate(base, freq);
  const shift = (d) => (d ? (freq === "monthly" ? addMonths(d, 1) : addDays(d, Math.round((parseYmd(nb) - parseYmd(base)) / 864e5))) : null);
  const { id, created_at, updated_at, done_at, user_id, ...rest } = t;
  return { ...rest, day: t.mode === "tag" ? shift(t.day) : null, deadline_date: shift(t.deadline_date), done_at: null };
}

/* ---------- Abhaken ---------- */
export async function toggleDone(id) {
  const t = db.todos.find((x) => x.id === id);
  if (!t) return;
  if (t.done_at) { await update("todos", id, { done_at: null }); return; }
  await update("todos", id, { done_at: new Date().toISOString() });
  const next = nextOccurrence(t);
  let created = null;
  if (next) created = await insert("todos", next);
  toast(next ? `Erledigt – nächstes Mal ${niceDate(next.day || next.deadline_date)}` : "Erledigt", {
    label: "Rückgängig",
    run: async () => { await update("todos", id, { done_at: null }); if (created) await remove("todos", created.id); },
  });
}

/* ---------- Bausteine ---------- */
function meta(t) {
  const out = [];
  if (t.priority > 0) out.push(`<span class="m prio p${t.priority}">${icon("flag")}${PRIO[t.priority]}</span>`);
  const ty = typeOf(t);
  if (ty && ui.filter !== ty.id) out.push(`<span class="m">${esc(ty.name)}</span>`);
  const p = projectOf(t);
  if (p && ui.filter !== typeByKind("projekt")?.id) out.push(`<span class="m">${icon("folder")}${esc(p.name)}</span>`);
  if (t.mode === "tag" && t.day) {
    const late = !t.done_at && t.day < today();
    out.push(`<span class="m ${late ? "late" : ""}">${icon(kindOf(t) === "erinnerung" ? "bell" : "day")}${niceDate(t.day)}${t.day_time ? " · " + hm(t.day_time) : ""}</span>`);
  }
  if (t.mode === "termin") {
    const evs = eventsOfTodo(t);
    const next = evs.find((e) => evEnd(e) > new Date()) || evs[evs.length - 1];
    if (next) out.push(`<span class="m">${icon("calendar")}${esc(next.title || "Termin")} · ${niceDate(evDay(next))}${next.all_day ? "" : " · " + timeLabel(next).split("–")[0]}${evs.length > 1 ? ` (+${evs.length - 1})` : ""}</span>`);
    else out.push(`<span class="m late">${icon("calendar")}Kein Termin verknüpft</span>`);
  }
  if (t.deadline_date) {
    const late = !t.done_at && t.deadline_date < today();
    const soon = !late && !t.done_at && t.deadline_date <= addDays(today(), 2);
    out.push(`<span class="m ${late ? "late" : soon ? "soon" : ""}">${icon("deadline")}bis ${niceDate(t.deadline_date)}${t.deadline_time ? " · " + hm(t.deadline_time) : ""}</span>`);
  }
  if (t.recurrence?.freq) out.push(`<span class="m">${icon("repeat")}${esc(RECUR.find((r) => r[0] === t.recurrence.freq)?.[1] || "")}</span>`);
  if (t.note) out.push(`<span class="m">${icon("note")}</span>`);
  return out.join("");
}

export function row(t, compact = false) {
  const done = !!t.done_at;
  return `<li class="td ${done ? "done" : ""}">
    <button type="button" class="chk" data-act="todo-toggle" data-id="${t.id}" role="checkbox" aria-checked="${done}" aria-label="${esc(t.title)} ${done ? "wieder öffnen" : "erledigen"}">${icon(done ? "circleCheck" : "circle")}</button>
    <button type="button" class="td-main" data-act="todo-open" data-id="${t.id}">
      <span class="td-title">${esc(t.title)}</span>
      ${compact && !t.priority && !t.deadline_date ? "" : `<span class="td-meta">${meta(t)}</span>`}
    </button>
  </li>`;
}

const group = (title, list, cls = "") => (list.length ? `<section class="tgroup ${cls}"><h3>${esc(title)}<span>${list.length}</span></h3><ul class="tlist">${sortList(list).map((t) => row(t)).join("")}</ul></section>` : "");

function addForm(ctx, placeholder, extra = "") {
  return `<form class="tadd glass" data-form="todo-add" data-ctx="${esc(ctx)}" ${extra}>
    ${icon("plus")}<input name="title" placeholder="${esc(placeholder)}" autocomplete="off" aria-label="${esc(placeholder)}" maxlength="300">
    <button type="submit" class="btn pri sm">Hinzufügen</button>
  </form>`;
}

function emptyState(text) { return `<p class="tempty">${esc(text)}</p>`; }

function doneSection(list) {
  if (!list.length) return "";
  const recent = list.sort((a, b) => b.done_at.localeCompare(a.done_at)).slice(0, 40);
  return `<details class="tdone"><summary>Erledigt <span>${list.length}</span>${icon("down")}</summary><ul class="tlist">${recent.map((t) => row(t, true)).join("")}</ul></details>`;
}

/* ---------- Ansicht ---------- */
export function view() {
  if (!db.loaded) return `<p class="tempty">Lädt …</p>`;
  const types = sortedTypes();
  const valid = ["alle", "inbox", "heute", ...types.map((t) => t.id)];
  if (!valid.includes(ui.filter)) ui.filter = "alle";
  const o = open();
  const count = {
    alle: o.length,
    inbox: o.filter((t) => !t.type_id).length,
    heute: o.filter((t) => isToday(t) || isOverdue(t)).length,
  };
  types.forEach((ty) => (count[ty.id] = o.filter((t) => t.type_id === ty.id).length));
  const chip = (key, label) => `<button type="button" class="fchip" data-act="todo-filter" data-f="${key}" aria-pressed="${ui.filter === key}">${esc(label)}${count[key] ? `<span>${count[key]}</span>` : ""}</button>`;

  const f = ui.filter;
  const ty = types.find((t) => t.id === f);
  let body = "", add = "";
  const doneAll = db.todos.filter((t) => t.done_at);

  if (f === "alle") {
    add = addForm("inbox", "Neues To-do – landet in der Inbox");
    body = group("Überfällig", o.filter(isOverdue), "late")
      + group("Heute", o.filter((t) => isToday(t) && !isOverdue(t)))
      + group("Demnächst", o.filter((t) => dueOf(t) && dueOf(t) > today()))
      + group("Ohne Datum", o.filter((t) => !dueOf(t)));
    if (!o.length) body = emptyState("Alles erledigt. Neue To-dos trägst du oben ein.");
    body += doneSection(doneAll);
  } else if (f === "inbox") {
    add = addForm("inbox", "Schnell etwas festhalten");
    const l = o.filter((t) => !t.type_id);
    body = l.length ? `<p class="thint">Noch nicht einsortiert. Antippen und einen Typ wählen.</p><ul class="tlist">${sortList(l).map((t) => row(t)).join("")}</ul>` : emptyState("Die Inbox ist leer.");
  } else if (f === "heute") {
    add = addForm("heute", "Neues To-do für heute");
    body = group("Überfällig", o.filter(isOverdue), "late") + group("Heute", o.filter((t) => isToday(t) && !isOverdue(t)));
    if (!count.heute) body = emptyState("Für heute ist nichts mehr offen.");
    body += doneSection(doneAll.filter((t) => t.done_at.slice(0, 10) === today() || (t.done_at && new Date(t.done_at).toDateString() === new Date().toDateString())));
  } else if (ty?.kind === "projekt") {
    const projs = [...db.projects].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, "de"));
    const noProj = o.filter((t) => t.type_id === ty.id && !t.project_id);
    body = projs.map((p) => {
      const l = o.filter((t) => t.project_id === p.id);
      return `<section class="tgroup proj"><h3>${icon("folder")}${esc(p.name)}<span>${l.length || ""}</span></h3>
        ${l.length ? `<ul class="tlist">${sortList(l).map((t) => row(t)).join("")}</ul>` : ""}
        <form class="tadd mini" data-form="todo-add" data-ctx="project" data-project="${p.id}">${icon("plus")}<input name="title" placeholder="To-do für ${esc(p.name)}" autocomplete="off" aria-label="Neues To-do für ${esc(p.name)}" maxlength="300"></form>
      </section>`;
    }).join("") + (noProj.length ? group("Ohne Projekt – bitte zuordnen", noProj, "late") : "");
    if (!projs.length) body = emptyState("Noch keine Projekte. Sie kommen mit dem Projekt-Modul.");
  } else if (ty) {
    add = addForm("type:" + ty.id, ty.kind === "besorgung" ? "Was muss besorgt werden?" : ty.kind === "erinnerung" ? "Woran soll ich dich erinnern?" : `Neues To-do: ${ty.name}`);
    const l = o.filter((t) => t.type_id === ty.id);
    if (ty.kind === "erinnerung") body = `<p class="thint">${icon("bell")}Erinnerungen melden sich zur Uhrzeit als Benachrichtigung – auf jedem Gerät, auf dem du sie unter <a href="#/einstellungen">Einstellungen → Benachrichtigungen</a> eingeschaltet hast.</p>`;
    body += l.length ? `<ul class="tlist ${ty.kind === "besorgung" ? "shop" : ""}">${sortList(l).map((t) => row(t, ty.kind === "besorgung")).join("")}</ul>` : emptyState(ty.kind === "besorgung" ? "Nichts zu besorgen." : "Hier ist nichts offen.");
    body += doneSection(doneAll.filter((t) => t.type_id === ty.id));
  }

  return `
    <header class="mod-head"><span class="ti">${icon("todos")}</span><div><h1>To-dos</h1></div></header>
    <div class="tbar">
      <div class="fchips" role="toolbar" aria-label="Filter">${chip("alle", "Alle")}${chip("inbox", "Inbox")}${chip("heute", "Heute")}${types.map((t) => chip(t.id, t.kind === "projekt" ? "Projekte" : t.name)).join("")}</div>
      <label class="tsort">${icon("sort")}<span class="sr-only">Sortieren nach</span>
        <select data-act="todo-sort">${[["datum", "Datum"], ["prio", "Priorität"], ["projekt", "Projekt"]].map(([k, l]) => `<option value="${k}" ${ui.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      </label>
    </div>
    ${add}
    <div class="tbody">${body}</div>`;
}

/* ---------- Startseite: „Heute fällig“ ---------- */
export function homePanel() {
  if (!db.loaded) return `<p class="empty">Lädt …</p>`;
  const l = sortList(open().filter((t) => isToday(t) || isOverdue(t)));
  const doneToday = db.todos.filter((t) => t.done_at && new Date(t.done_at).toDateString() === new Date().toDateString()).length;
  if (!l.length) return `<p class="empty">${doneToday ? `Alles erledigt – ${doneToday} heute abgehakt.` : "Für heute ist nichts fällig."}<small>Neue To-dos trägst du im To-do-Modul ein.</small></p>`;
  const shown = l.slice(0, 7);
  return `<ul class="tlist home">${shown.map((t) => row(t)).join("")}</ul>${l.length > shown.length ? `<a class="more" href="#/todos">${l.length - shown.length} weitere</a>` : ""}`;
}

/* ---------- Bearbeiten ---------- */
let editId = null, confirmDel = false, saveT = null;

function editorHtml(t) {
  const types = sortedTypes();
  const k = kindOf(t);
  const projs = [...db.projects].sort((a, b) => a.sort - b.sort);
  const seg = (name, val, opts) => `<div class="seg" role="radiogroup">${opts.map(([v, l, dis]) => `<button type="button" role="radio" aria-checked="${String(val) === String(v)}" data-act="todo-seg" data-f="${name}" data-v="${v}" ${dis ? "disabled title='" + esc(dis) + "'" : ""}>${l}</button>`).join("")}</div>`;
  return `<div class="ed-head"><h2>To-do bearbeiten</h2><button type="button" class="icon-btn" data-act="todo-close" aria-label="Schließen">${icon("x")}</button></div>
    <label class="field"><span>Titel</span><input data-f="title" value="${esc(t.title)}" maxlength="300" required></label>
    <div class="ed-grid">
      <label class="field"><span>Typ</span><select data-f="type_id"><option value="">Inbox (noch nicht einsortiert)</option>${types.map((ty) => `<option value="${ty.id}" ${t.type_id === ty.id ? "selected" : ""}>${esc(ty.name)}</option>`).join("")}</select></label>
      <label class="field"><span>Projekt</span><select data-f="project_id"><option value="">Kein Projekt</option>${projs.map((p) => `<option value="${p.id}" ${t.project_id === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
    </div>
    ${k === "projekt" && !t.project_id ? `<p class="warn">Typ „Projekt“ braucht ein Projekt.</p>` : ""}
    <div class="field"><span>Zuordnung</span>${seg("mode", t.mode, [["tag", "An einem Tag"], ["termin", "An einem Termin"], ["frei", "Frei"]])}</div>
    ${t.mode === "termin" ? termHtml(t) : ""}
    ${t.mode === "tag" ? `<div class="ed-grid"><label class="field"><span>Tag</span><input type="date" data-f="day" value="${t.day || ""}"></label><label class="field"><span>Uhrzeit ${k === "erinnerung" ? "(für die Erinnerung)" : "(optional)"}</span><input type="time" data-f="day_time" value="${hm(t.day_time)}"></label></div>` : ""}
    ${k === "erinnerung" && (t.mode !== "tag" || !t.day || !t.day_time) ? `<p class="warn">Eine Erinnerung braucht einen Tag und eine Uhrzeit.</p>` : ""}
    <div class="ed-grid">
      <label class="field"><span>Deadline (optional)</span><input type="date" data-f="deadline_date" value="${t.deadline_date || ""}"></label>
      <label class="field"><span>Uhrzeit der Deadline</span><input type="time" data-f="deadline_time" value="${hm(t.deadline_time)}" ${t.deadline_date ? "" : "disabled"}></label>
    </div>
    <div class="field"><span>Priorität</span>${seg("priority", t.priority, PRIO.map((l, i) => [i, l]))}</div>
    <label class="field"><span>Wiederholung</span><select data-f="recurrence">${RECUR.map(([v, l]) => `<option value="${v}" ${(t.recurrence?.freq || "") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    ${t.recurrence?.freq && !((t.mode === "tag" && t.day) || t.deadline_date) ? `<p class="warn">Für eine Wiederholung braucht das To-do einen Tag oder eine Deadline.</p>` : ""}
    <label class="field"><span>Notiz</span><textarea data-f="note" rows="3" placeholder="Details, Links, Gedanken …">${esc(t.note || "")}</textarea></label>
    <div class="ed-foot">
      <button type="button" class="btn ${confirmDel ? "danger" : ""}" data-act="todo-delete">${icon("trash")}${confirmDel ? "Wirklich löschen?" : "Löschen"}</button>
      <span class="sp"></span>
      <button type="button" class="btn" data-act="todo-toggle-ed">${icon(t.done_at ? "circle" : "check")}${t.done_at ? "Wieder öffnen" : "Erledigt"}</button>
      <button type="button" class="btn pri" data-act="todo-close">Fertig</button>
    </div>`;
}

/** Termin-To-do: verknüpfte Termine und Auswahl weiterer Termine (nächste 60 Tage). */
function termHtml(t) {
  const links = linksOfTodo(t);
  const linked = new Set(links.map((l) => l.event_uid + "|" + l.event_instance));
  const from = new Date(); from.setHours(0, 0, 0, 0);
  const to = new Date(+from + 60 * 864e5);
  const upcoming = db.events.filter((e) => isVisible(e) && evEnd(e) > from && evStart(e) < to && !linked.has(e.uid + "|" + e.instance))
    .sort((a, b) => evStart(a) - evStart(b)).slice(0, 200);
  const label = (e) => { const d = evStart(e); return `${WDS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}. ${e.all_day ? "ganztägig" : timeLabel(e).split("–")[0]} · ${e.title || "Ohne Titel"}`; };
  const rows = links.map((l) => {
    const e = eventOfLink(l);
    return `<li style="--e:${e ? evColor(e) : "#5E5E5E"}"><i></i>${e
      ? `<a href="#/kalender/${evDay(e)}" data-act="todo-close"><b>${esc(e.title || "Ohne Titel")}</b><span>${niceDate(evDay(e))}${e.all_day ? "" : " · " + timeLabel(e)}</span></a>`
      : `<span><b>Termin nicht gefunden</b><span>Vielleicht in Apple gelöscht oder außerhalb des Zeitraums.</span></span>`}
      <button type="button" class="icon-btn" data-act="todo-unlink" data-id="${l.id}" aria-label="Verknüpfung lösen">${icon("x")}</button></li>`;
  }).join("");
  return `<div class="field"><span>Termine</span>
    ${rows ? `<ul class="td-events">${rows}</ul>` : `<p class="warn">Noch kein Termin verknüpft.</p>`}
    ${upcoming.length ? `<select data-f="linkevent" aria-label="Termin verknüpfen"><option value="">Termin verknüpfen …</option>${upcoming.map((e) => `<option value="${e.id}">${esc(label(e))}</option>`).join("")}</select>`
      : `<p class="hint sm">In den nächsten 60 Tagen gibt es keine weiteren Termine.</p>`}
  </div>`;
}

function renderEditor() {
  const bg = $("#todo-editor");
  const t = db.todos.find((x) => x.id === editId);
  if (!bg) return;
  if (!t) { closeEditor(); return; }
  const form = bg.querySelector(".editor");
  const active = document.activeElement?.dataset?.f;
  const sel = document.activeElement?.selectionStart;
  form.innerHTML = editorHtml(t);
  if (active) { const el = form.querySelector(`[data-f="${active}"]`); if (el) { el.focus(); try { if (sel != null) el.setSelectionRange(sel, sel); } catch {} } }
}

export function openEditor(id, focusTitle = false) {
  editId = id; confirmDel = false;
  closeEditor(true);
  const bg = document.createElement("div");
  bg.id = "todo-editor"; bg.className = "sheet-bg editor-bg";
  bg.innerHTML = `<form class="editor glass" role="dialog" aria-label="To-do bearbeiten" onsubmit="return false"></form>`;
  document.body.append(bg);
  renderEditor();
  const form = bg.querySelector(".editor");
  bg.addEventListener("mousedown", (e) => { if (e.target === bg) closeEditor(); });
  form.addEventListener("input", onEditInput);
  form.addEventListener("change", onEditChange);
  form.addEventListener("click", onEditClick);
  form.addEventListener("keydown", (e) => { if (e.key === "Escape") closeEditor(); if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); closeEditor(); } });
  (focusTitle ? form.querySelector('[data-f="title"]') : form.querySelector("button, input"))?.focus();
}
export function closeEditor(silent = false) {
  const bg = $("#todo-editor");
  if (bg) bg.remove();
  if (!silent) { clearTimeout(saveT); editId = null; }
}
export const editorOpen = () => !!$("#todo-editor");
export function refreshEditor() {
  if (!editorOpen()) return;
  const a = document.activeElement;
  if (a && $("#todo-editor").contains(a) && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && a.type === "text") || a.dataset.f === "title")) return;
  renderEditor();
}

function patchFromField(el) {
  const f = el.dataset.f, v = el.value;
  const t = db.todos.find((x) => x.id === editId);
  if (!t) return null;
  if (f === "title") return v.trim() ? { title: v.trim() } : null;
  if (f === "type_id") {
    const patch = { type_id: v || null };
    const ty = db.todoTypes.find((x) => x.id === v);
    if (ty?.kind === "erinnerung" && t.mode !== "tag") Object.assign(patch, { mode: "tag", day: t.day || today() });
    return patch;
  }
  if (f === "project_id") {
    const patch = { project_id: v || null };
    if (v && !t.type_id && typeByKind("projekt")) patch.type_id = typeByKind("projekt").id;
    return patch;
  }
  if (f === "day") return { day: v || null };
  if (f === "day_time") return { day_time: v || null };
  if (f === "deadline_date") return v ? { deadline_date: v } : { deadline_date: null, deadline_time: null };
  if (f === "deadline_time") return { deadline_time: v || null };
  if (f === "recurrence") return { recurrence: v ? { freq: v, interval: 1 } : null };
  if (f === "linkevent") return null;
  if (f === "note") return { note: v.trim() ? v : null };
  return null;
}
function onEditInput(e) {
  const el = e.target;
  if (!["title", "note"].includes(el.dataset.f)) return;
  clearTimeout(saveT);
  const id = editId;
  saveT = setTimeout(() => { const p = patchFromField(el); if (p && id === editId) update("todos", id, p); }, 400);
}
async function onEditChange(e) {
  const el = e.target;
  if (el.dataset.f === "linkevent") {
    const ev = db.events.find((x) => x.id === el.value);
    if (ev) await insert("todoEventLinks", { todo_id: editId, event_uid: ev.uid, event_instance: ev.instance });
    renderEditor(); return;
  }
  if (!el.dataset.f || ["title", "note"].includes(el.dataset.f)) return;
  const p = patchFromField(el);
  if (p) { await update("todos", editId, p); renderEditor(); }
}
async function onEditClick(e) {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  if (act === "todo-close") { flushText(); closeEditor(); }
  if (act === "todo-seg") {
    const f = b.dataset.f, v = b.dataset.v;
    const t = db.todos.find((x) => x.id === editId);
    if (f === "priority") await update("todos", editId, { priority: Number(v) });
    if (f === "mode") {
      await update("todos", editId, v === "tag" ? { mode: "tag", day: t.day || today() } : { mode: v, day: null, day_time: null });
      if (v !== "termin") for (const l of linksOfTodo(t)) await remove("todoEventLinks", l.id);
    }
    renderEditor();
  }
  if (act === "todo-unlink") { await remove("todoEventLinks", b.dataset.id); renderEditor(); }
  if (act === "todo-toggle-ed") { flushText(); await toggleDone(editId); renderEditor(); }
  if (act === "todo-delete") {
    if (!confirmDel) { confirmDel = true; renderEditor(); return; }
    const links = linksOfTodo({ id: editId });
    for (const l of links) await remove("todoEventLinks", l.id);
    const row = await remove("todos", editId);
    closeEditor();
    if (row) toast("Gelöscht", { label: "Rückgängig", run: async () => { await restore("todos", row); for (const l of links) await restore("todoEventLinks", l); } });
  }
}
function flushText() {
  const form = $("#todo-editor .editor");
  if (!form) return;
  clearTimeout(saveT);
  for (const el of form.querySelectorAll('[data-f="title"], [data-f="note"]')) {
    const p = patchFromField(el);
    const t = db.todos.find((x) => x.id === editId);
    if (p && t && Object.entries(p).some(([k, v]) => (t[k] ?? null) !== v)) update("todos", editId, p);
  }
}

/* ---------- Ereignisse aus der Liste ---------- */
export async function onClick(b) {
  const act = b.dataset.act;
  if (act === "todo-toggle") await toggleDone(b.dataset.id);
  if (act === "todo-open") openEditor(b.dataset.id);
  if (act === "todo-filter") { ui.filter = b.dataset.f; return "render"; }
}
export function onChange(el) {
  if (el.dataset.act === "todo-sort") { ui.sort = el.value; return "render"; }
}
export async function onSubmit(form) {
  const input = form.querySelector('input[name="title"]');
  const title = input.value.trim();
  if (!title) return;
  const ctx = form.dataset.ctx;
  const row = { title, type_id: null, project_id: null, mode: "frei", priority: 0 };
  let openAfter = false;
  if (ctx === "heute") Object.assign(row, { type_id: typeByKind("privat")?.id || null, mode: "tag", day: today() });
  if (ctx === "project") Object.assign(row, { type_id: typeByKind("projekt")?.id || null, project_id: form.dataset.project });
  if (ctx?.startsWith("type:")) {
    const ty = db.todoTypes.find((x) => x.id === ctx.slice(5));
    row.type_id = ty?.id || null;
    if (ty?.kind === "erinnerung") { Object.assign(row, { mode: "tag", day: today() }); openAfter = true; }
  }
  input.value = "";
  const created = await insert("todos", row);
  if (created && openAfter) openEditor(created.id);
  return form.dataset.project ? `[data-project="${form.dataset.project}"] input` : null;
}

/* ---------- Einstellungen: Typen ---------- */
export function settingsSection() {
  const types = sortedTypes();
  const builtIn = { projekt: "Braucht ein Projekt", privat: "Ohne Projekt", besorgung: "Kurze Abhakliste", erinnerung: "Mit Tag und Uhrzeit", eigen: "Eigener Typ" };
  return `<section class="glass">
    <h2>To-do-Typen</h2>
    <p class="hint">Umbenennen, sortieren und eigene Typen anlegen. Die vier Grundtypen lassen sich nicht löschen, weil sie Verhalten steuern.</p>
    <ul class="tylist">${types.map((t, i) => `<li>
      <input value="${esc(t.name)}" data-act="todo-type-name" data-id="${t.id}" aria-label="Name des Typs" maxlength="40">
      <span class="tykind">${builtIn[t.kind]}</span>
      <span class="tymv">
        <button type="button" class="icon-btn" data-act="todo-type-move" data-id="${t.id}" data-dir="-1" aria-label="Nach oben" ${i === 0 ? "disabled" : ""}>${icon("up")}</button>
        <button type="button" class="icon-btn" data-act="todo-type-move" data-id="${t.id}" data-dir="1" aria-label="Nach unten" ${i === types.length - 1 ? "disabled" : ""}>${icon("down")}</button>
        ${t.kind === "eigen" ? `<button type="button" class="icon-btn" data-act="todo-type-del" data-id="${t.id}" aria-label="Typ löschen">${icon("trash")}</button>` : `<span class="icon-btn ph"></span>`}
      </span></li>`).join("")}</ul>
    <form class="tadd mini" data-form="todo-type-add">${icon("plus")}<input name="title" placeholder="Neuer Typ, z. B. Uni" maxlength="40" aria-label="Neuer Typ"></form>
  </section>`;
}
export async function onSettingsClick(b) {
  const act = b.dataset.act, id = b.dataset.id;
  if (act === "todo-type-move") {
    const types = sortedTypes();
    const i = types.findIndex((t) => t.id === id), j = i + Number(b.dataset.dir);
    if (j < 0 || j >= types.length) return;
    [types[i], types[j]] = [types[j], types[i]];
    await Promise.all(types.map((t, k) => (t.sort !== k + 1 ? update("todoTypes", t.id, { sort: k + 1 }) : null)));
  }
  if (act === "todo-type-del") {
    const n = db.todos.filter((t) => t.type_id === id && !t.done_at).length;
    const row = await remove("todoTypes", id);
    db.todos.forEach((t) => { if (t.type_id === id) t.type_id = null; });
    if (row) toast(n ? `Typ gelöscht – ${n} To-dos liegen jetzt in der Inbox` : "Typ gelöscht");
  }
}
let nameT = null;
export function onSettingsInput(el) {
  if (el.dataset.act !== "todo-type-name") return;
  clearTimeout(nameT);
  nameT = setTimeout(() => { const v = el.value.trim(); if (v) update("todoTypes", el.dataset.id, { name: v }); }, 500);
}
export async function onTypeAdd(form) {
  const input = form.querySelector("input");
  const name = input.value.trim();
  if (!name) return;
  input.value = "";
  await insert("todoTypes", { name, kind: "eigen", sort: Math.max(0, ...db.todoTypes.map((t) => t.sort)) + 1 });
}

/* Kennzahl für das Dashboard */
export function dashCount() {
  if (!db.loaded) return null;
  const l = open().filter((t) => isToday(t) || isOverdue(t));
  return { due: l.length, overdue: l.filter(isOverdue).length };
}
