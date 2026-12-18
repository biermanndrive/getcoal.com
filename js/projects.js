// Projekt-Modul: Graph (Hauptansicht), Liste, Board und Detailansicht mit Zielen, To-dos, Arbeitstagen, Logbuch und Notizen.
import { icon } from "./icons.js";
import { db, insert, update, remove, restore } from "./data.js";
import { $, $$, esc, state, today, addDays, parseYmd, ymd, niceDate, toast, WDS, MON, MONS } from "./core.js";
import { colorHex, PALETTE } from "./modules.js";
import * as todos from "./todos.js";

/* ---------- Zustand der Ansicht ---------- */
const ui = {
  view: localStorage.getItem("coal-proj-view") || "graph",
  boardBy: "status",
  sort: "status",
  connect: false, connectFrom: null,
  zoom: 1, panX: null, panY: null,
  month: null, // Arbeitstage-Kalender im Detail
  confirmDel: false,
};
const setView = (v) => { ui.view = v; try { localStorage.setItem("coal-proj-view", v); } catch {} };

/* ---------- Hilfen ---------- */
export const cats = () => state.settings.projectCategories;
export const stats = () => state.settings.projectStatuses;
const catOf = (p) => cats().find((c) => c.key === p.category) || { key: p.category || "", name: p.category || "Ohne Kategorie", color: "weiss" };
const statusOf = (p) => stats().find((s) => s.key === p.status) || { key: p.status, name: p.status || "–", kind: "offen" };
const catColor = (p) => colorHex(catOf(p).color);
const byName = (a, b) => a.name.localeCompare(b.name, "de");
const sortedProjects = () => [...db.projects].sort((a, b) => a.sort - b.sort || byName(a, b));
const goalsOf = (id) => db.projectGoals.filter((g) => g.project_id === id).sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
const logsOf = (id) => db.projectLogs.filter((l) => l.project_id === id);
const notesOf = (id) => db.notes.filter((n) => n.project_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at));
const openTodosOf = (id) => db.todos.filter((t) => t.project_id === id && !t.done_at);
const lastWorked = (id) => logsOf(id).map((l) => l.day).sort().pop() || null;
const neighbours = (id) => db.projectEdges.filter((e) => e.a === id || e.b === id).map((e) => (e.a === id ? e.b : e.a));
const edgeBetween = (a, b) => db.projectEdges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
const minutesText = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? " " + (m % 60) + " min" : ""}` : `${m} min`);
const LINK_TYPES = [["claude-projekt", "Claude-Projekt"], ["chat", "Claude-Chat"], ["github", "GitHub"], ["obsidian", "Obsidian"], ["supabase", "Supabase"], ["web", "Link"]];
const linkTypeName = (t) => (LINK_TYPES.find((x) => x[0] === t) || LINK_TYPES[5])[1];
const goalProgress = (id) => { const g = goalsOf(id); return g.length ? `${g.filter((x) => x.done_at).length}/${g.length}` : "–"; };

/* ---------- Kopf des Moduls ---------- */
function head() {
  const seg = (v, label, ico) => `<button type="button" role="tab" aria-selected="${ui.view === v}" data-act="proj-view" data-v="${v}">${icon(ico)}<span>${label}</span></button>`;
  return `<header class="mod-head"><span class="ti">${icon("projects")}</span><div><h1>Projekte</h1></div></header>
    <div class="pbar">
      <div class="seg2" role="tablist" aria-label="Ansicht">${seg("graph", "Graph", "projects")}${seg("liste", "Liste", "todos")}${seg("board", "Board", "grid")}</div>
      <form class="tadd pnew" data-form="proj-new">${icon("plus")}<input name="title" placeholder="Neues Projekt" aria-label="Neues Projekt" maxlength="80" autocomplete="off"></form>
    </div>`;
}

/* ---------- Graph ---------- */
function layoutMissing(list) {
  const missing = list.filter((p) => p.pos_x == null || p.pos_y == null);
  const n = list.length;
  missing.forEach((p) => {
    const i = list.indexOf(p);
    const a = (i / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
    p._x = Math.cos(a) * 240; p._y = Math.sin(a) * 200;
  });
  list.forEach((p) => { if (p.pos_x != null && p.pos_y != null) { p._x = p.pos_x; p._y = p.pos_y; } });
}
function graphView() {
  const list = sortedProjects();
  layoutMissing(list);
  const recent = addDays(today(), -7);
  const edges = db.projectEdges.map((e) => {
    const a = list.find((p) => p.id === e.a), b = list.find((p) => p.id === e.b);
    if (!a || !b) return "";
    return `<line class="pedge" data-a="${a.id}" data-b="${b.id}" x1="${a._x}" y1="${a._y}" x2="${b._x}" y2="${b._y}"/>`;
  }).join("");
  const nodes = list.map((p) => {
    const st = statusOf(p), c = catColor(p), lw = lastWorked(p);
    const hot = lw && lw >= recent;
    const open = openTodosOf(p.id).length;
    return `<g class="pnode k-${st.kind} ${ui.connectFrom === p.id ? "sel" : ""}" data-id="${p.id}" transform="translate(${p._x} ${p._y})" tabindex="0" role="button" aria-label="${esc(p.name)}, ${esc(st.name)}">
      ${hot ? `<circle class="halo" r="46" fill="url(#pglow)" style="--c:${c}"/>` : ""}
      <circle class="disc" r="28" style="--c:${c}"/>
      <circle class="core" r="7" style="--c:${c}"/>
      ${open ? `<text class="badge" x="22" y="-18">${open}</text>` : ""}
      <text class="pname" y="50">${esc(p.name)}</text>
      <text class="pstat" y="67">${esc(st.name.toUpperCase())}</text>
    </g>`;
  }).join("");
  const legend = cats().filter((c) => list.some((p) => p.category === c.key)).map((c) => `<span><i style="background:${colorHex(c.color)}"></i>${esc(c.name)}</span>`).join("");
  return `<div class="pgraph-wrap glass">
    <svg class="pgraph" data-graph role="application" aria-label="Projekt-Graph. Ziehen verschiebt, Mausrad zoomt.">
      <defs><radialGradient id="pglow"><stop offset="0" stop-color="var(--accent)" stop-opacity=".45"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></radialGradient></defs>
      <g class="world">${edges}${nodes}</g>
    </svg>
    <div class="gtools">
      <button type="button" class="icon-btn" data-act="proj-zoom" data-d="1.2" aria-label="Vergrößern">${icon("plus")}</button>
      <button type="button" class="icon-btn" data-act="proj-zoom" data-d="0.83" aria-label="Verkleinern"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M5 12h14"/></svg></button>
      <button type="button" class="icon-btn" data-act="proj-fit" aria-label="Alle zeigen">${icon("grid")}</button>
      <button type="button" class="btn sm ${ui.connect ? "pri" : ""}" data-act="proj-connect">${icon("link")}${ui.connect ? "Verbinden: an" : "Verbinden"}</button>
    </div>
    ${ui.connect ? `<p class="ghint">${ui.connectFrom ? "Jetzt das zweite Projekt antippen. Gibt es die Linie schon, wird sie entfernt." : "Erstes Projekt antippen."}</p>` : ""}
    ${legend ? `<div class="glegend">${legend}</div>` : ""}
  </div>`;
}

function applyTransform(svg) {
  const g = svg.querySelector(".world");
  g.setAttribute("transform", `translate(${ui.panX} ${ui.panY}) scale(${ui.zoom})`);
}
function fit(svg) {
  const list = sortedProjects(); layoutMissing(list);
  const r = svg.getBoundingClientRect();
  if (!list.length || !r.width) { ui.panX = r.width / 2; ui.panY = r.height / 2; ui.zoom = 1; return; }
  const xs = list.map((p) => p._x), ys = list.map((p) => p._y);
  const minX = Math.min(...xs) - 90, maxX = Math.max(...xs) + 90, minY = Math.min(...ys) - 70, maxY = Math.max(...ys) + 100;
  ui.zoom = Math.max(0.35, Math.min(1.6, Math.min(r.width / (maxX - minX), r.height / (maxY - minY))));
  ui.panX = r.width / 2 - ((minX + maxX) / 2) * ui.zoom;
  ui.panY = r.height / 2 - ((minY + maxY) / 2) * ui.zoom;
}

function mountGraph() {
  const svg = $("[data-graph]");
  if (!svg) return;
  if (ui.panX == null) fit(svg);
  applyTransform(svg);
  const pts = new Map();
  let drag = null, pinch = null;
  const toWorld = (cx, cy) => { const r = svg.getBoundingClientRect(); return [(cx - r.left - ui.panX) / ui.zoom, (cy - r.top - ui.panY) / ui.zoom]; };

  svg.addEventListener("pointerdown", (e) => {
    svg.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), zoom: ui.zoom, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 };
      drag = null; return;
    }
    const node = e.target.closest(".pnode");
    if (node) {
      const p = db.projects.find((x) => x.id === node.dataset.id);
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      const cur = node.transform.baseVal.consolidate()?.matrix;
      drag = { type: "node", node, id: node.dataset.id, ox: wx - (cur?.e ?? p._x), oy: wy - (cur?.f ?? p._y), sx: e.clientX, sy: e.clientY, moved: false };
    } else drag = { type: "pan", sx: e.clientX, sy: e.clientY, px: ui.panX, py: ui.panY, moved: false };
  });
  svg.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoomAt(svg, pinch.cx, pinch.cy, (pinch.zoom * d) / pinch.d / ui.zoom);
      return;
    }
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
    if (!drag.moved) return;
    if (drag.type === "pan") { ui.panX = drag.px + (e.clientX - drag.sx); ui.panY = drag.py + (e.clientY - drag.sy); applyTransform(svg); }
    else {
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      const x = wx - drag.ox, y = wy - drag.oy;
      drag.x = x; drag.y = y;
      drag.node.setAttribute("transform", `translate(${x} ${y})`);
      $$(`.pedge[data-a="${drag.id}"]`, svg).forEach((l) => { l.setAttribute("x1", x); l.setAttribute("y1", y); });
      $$(`.pedge[data-b="${drag.id}"]`, svg).forEach((l) => { l.setAttribute("x2", x); l.setAttribute("y2", y); });
    }
  });
  const end = async (e) => {
    pts.delete(e.pointerId);
    if (pinch) { if (pts.size < 2) pinch = null; drag = null; return; }
    const d = drag; drag = null;
    if (!d) return;
    if (d.type === "node") {
      if (d.moved) await update("projects", d.id, { pos_x: Math.round(d.x), pos_y: Math.round(d.y) });
      else nodeClick(d.id);
    }
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", (e) => { pts.delete(e.pointerId); drag = null; pinch = null; });
  svg.addEventListener("wheel", (e) => { e.preventDefault(); zoomAt(svg, e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  svg.addEventListener("keydown", (e) => { const n = e.target.closest?.(".pnode"); if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); nodeClick(n.dataset.id); } });
}
function zoomAt(svg, cx, cy, f) {
  const r = svg.getBoundingClientRect();
  const z = Math.max(0.3, Math.min(2.5, ui.zoom * f));
  const k = z / ui.zoom;
  ui.panX = cx - r.left - (cx - r.left - ui.panX) * k;
  ui.panY = cy - r.top - (cy - r.top - ui.panY) * k;
  ui.zoom = z;
  applyTransform(svg);
}
async function nodeClick(id) {
  if (!ui.connect) { location.hash = `#/projekte/${id}`; return; }
  if (!ui.connectFrom) { ui.connectFrom = id; rerender(); return; }
  if (ui.connectFrom === id) { ui.connectFrom = null; rerender(); return; }
  const ex = edgeBetween(ui.connectFrom, id);
  const a = ui.connectFrom; ui.connectFrom = null;
  if (ex) { await remove("projectEdges", ex.id); toast("Verbindung entfernt"); }
  else { await insert("projectEdges", { a, b: id }); toast("Verbunden"); }
}
let rerender = () => {};
export function setRerender(fn) { rerender = fn; }

/* ---------- Liste ---------- */
function listView() {
  const statusIdx = (p) => { const i = stats().findIndex((s) => s.key === p.status); return i < 0 ? 99 : i; };
  const list = sortedProjects().sort((a, b) =>
    ui.sort === "name" ? byName(a, b)
    : ui.sort === "kategorie" ? catOf(a).name.localeCompare(catOf(b).name, "de") || byName(a, b)
    : ui.sort === "zuletzt" ? (lastWorked(b) || "").localeCompare(lastWorked(a) || "") || byName(a, b)
    : statusIdx(a) - statusIdx(b) || byName(a, b));
  if (!list.length) return `<p class="tempty">Noch keine Projekte. Oben eintragen.</p>`;
  return `<div class="plist glass">
    <div class="plist-tools"><label class="tsort">${icon("sort")}<select data-act="proj-sort">${[["status", "Status"], ["kategorie", "Kategorie"], ["zuletzt", "Zuletzt bearbeitet"], ["name", "Name"]].map(([k, l]) => `<option value="${k}" ${ui.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
    <table><thead><tr><th>Projekt</th><th>Kategorie</th><th>Status</th><th>Nächster Schritt</th><th class="num">Ziele</th><th class="num">To-dos</th><th>Zuletzt</th></tr></thead><tbody>
    ${list.map((p) => { const st = statusOf(p), lw = lastWorked(p); return `<tr class="k-${st.kind}" data-act="proj-open" data-id="${p.id}" tabindex="0">
      <td class="pn"><i style="background:${catColor(p)}"></i>${esc(p.name)}</td>
      <td>${esc(catOf(p).name)}</td><td><span class="stag k-${st.kind}">${esc(st.name)}</span></td>
      <td class="ns">${esc(p.next_step || "")}</td>
      <td class="num mono">${goalProgress(p.id)}</td><td class="num mono">${openTodosOf(p.id).length || "–"}</td>
      <td class="mono">${lw ? niceDate(lw) : "–"}</td></tr>`; }).join("")}
    </tbody></table></div>`;
}

/* ---------- Board ---------- */
function boardView() {
  const cols = ui.boardBy === "status" ? stats().map((s) => ({ key: s.key, name: s.name })) : cats().map((c) => ({ key: c.key, name: c.name, color: colorHex(c.color) }));
  const field = ui.boardBy === "status" ? "status" : "category";
  const known = new Set(cols.map((c) => c.key));
  const list = sortedProjects();
  const stray = list.filter((p) => !known.has(p[field]));
  if (stray.length) cols.push({ key: "", name: "Ohne Zuordnung" });
  return `<div class="pboard-tools"><div class="seg2 small" role="tablist" aria-label="Spalten">
      <button type="button" role="tab" aria-selected="${ui.boardBy === "status"}" data-act="proj-boardby" data-v="status">Nach Status</button>
      <button type="button" role="tab" aria-selected="${ui.boardBy === "kategorie"}" data-act="proj-boardby" data-v="kategorie">Nach Kategorie</button>
    </div><span class="label">Karten ziehen, um sie zu verschieben</span></div>
    <div class="pboard" data-board data-field="${field}">
    ${cols.map((c) => { const items = c.key ? list.filter((p) => p[field] === c.key) : stray; return `<section class="pcol" data-col="${esc(c.key)}">
      <h3>${c.color ? `<i style="background:${c.color}"></i>` : ""}${esc(c.name)}<span>${items.length}</span></h3>
      <div class="pcards">${items.map((p) => { const st = statusOf(p); return `<article class="pcard glass k-${st.kind}" data-card="${p.id}" tabindex="0">
        <div class="pc-top"><i style="background:${catColor(p)}"></i><span class="pc-name">${esc(p.name)}</span></div>
        ${p.next_step ? `<p class="pc-next">${esc(p.next_step)}</p>` : ""}
        <div class="pc-meta mono"><span>${ui.boardBy === "status" ? esc(catOf(p).name) : esc(st.name)}</span><span>Ziele ${goalProgress(p.id)}</span>${openTodosOf(p.id).length ? `<span>${openTodosOf(p.id).length} offen</span>` : ""}</div>
      </article>`; }).join("")}</div></section>`; }).join("")}
  </div>`;
}
function mountBoard() {
  const board = $("[data-board]");
  if (!board) return;
  const field = board.dataset.field;
  let d = null;
  board.addEventListener("pointerdown", (e) => {
    const card = e.target.closest("[data-card]");
    if (!card || e.button > 0) return;
    d = { card, id: card.dataset.card, sx: e.clientX, sy: e.clientY, moved: false, ghost: null };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });
  function onMove(e) {
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    if (!d.moved) {
      d.moved = true;
      const r = d.card.getBoundingClientRect();
      d.ghost = d.card.cloneNode(true); d.ghost.classList.add("ghost");
      Object.assign(d.ghost.style, { width: r.width + "px", left: r.left + "px", top: r.top + "px" });
      d.dx = e.clientX - r.left; d.dy = e.clientY - r.top;
      document.body.append(d.ghost); d.card.classList.add("dragging");
    }
    e.preventDefault();
    d.ghost.style.left = e.clientX - d.dx + "px"; d.ghost.style.top = e.clientY - d.dy + "px";
    $$(".pcol", board).forEach((c) => c.classList.remove("over"));
    d.ghost.style.display = "none";
    const col = document.elementFromPoint(e.clientX, e.clientY)?.closest(".pcol");
    d.ghost.style.display = "";
    if (col) col.classList.add("over");
    d.col = col;
  }
  async function onUp() {
    window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp);
    if (!d) return;
    const cur = d; d = null;
    if (!cur.moved) { location.hash = `#/projekte/${cur.id}`; return; }
    cur.ghost?.remove(); cur.card.classList.remove("dragging");
    $$(".pcol", board).forEach((c) => c.classList.remove("over"));
    const key = cur.col?.dataset.col;
    if (key) await update("projects", cur.id, { [field]: key });
  }
}

/* ---------- Detailansicht ---------- */
function monthGrid(id) {
  const m = ui.month || today().slice(0, 7);
  const [y, mo] = m.split("-").map(Number);
  const first = new Date(y, mo - 1, 1), days = new Date(y, mo, 0).getDate();
  const off = (first.getDay() + 6) % 7;
  const worked = new Set(logsOf(id).map((l) => l.day));
  let cells = "";
  for (let i = 0; i < off; i++) cells += "<span></span>";
  for (let d = 1; d <= days; d++) {
    const s = `${m}-${String(d).padStart(2, "0")}`;
    cells += `<span class="${worked.has(s) ? "on" : ""} ${s === today() ? "td" : ""}" title="${worked.has(s) ? "gearbeitet" : ""}">${d}</span>`;
  }
  return `<div class="mcal"><div class="mcal-head"><button type="button" class="icon-btn" data-act="proj-month" data-d="-1" aria-label="Vormonat">${icon("back")}</button>
    <span class="label">${MON[mo - 1]} ${y}</span>
    <button type="button" class="icon-btn" data-act="proj-month" data-d="1" aria-label="Nächster Monat"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6l-6 6"/></svg></button></div>
    <div class="mcal-grid">${["M", "D", "M", "D", "F", "S", "S"].map((x) => `<b>${x}</b>`).join("")}${cells}</div></div>`;
}
function workTotals(id) {
  const logs = logsOf(id).filter((l) => l.minutes);
  const sum = (f) => logs.filter(f).reduce((s, l) => s + l.minutes, 0);
  const t = today(), d = parseYmd(t), mon = addDays(t, -((d.getDay() + 6) % 7)), month = t.slice(0, 7);
  return [["Gesamt", sum(() => true)], ["Diese Woche", sum((l) => l.day >= mon)], ["Dieser Monat", sum((l) => l.day.startsWith(month))]];
}

function detailView(id) {
  const p = db.projects.find((x) => x.id === id);
  if (!p) return `<p class="tempty">Projekt nicht gefunden. <a href="#/projekte">Zurück zur Übersicht</a></p>`;
  const st = statusOf(p);
  const goals = goalsOf(id);
  const nb = neighbours(id).map((n) => db.projects.find((x) => x.id === n)).filter(Boolean).sort(byName);
  const others = sortedProjects().filter((x) => x.id !== id && !nb.includes(x));
  const tlist = openTodosOf(id);
  const doneT = db.todos.filter((t) => t.project_id === id && t.done_at);
  const logs = logsOf(id).sort((a, b) => b.day.localeCompare(a.day) || b.created_at.localeCompare(a.created_at));
  const byDay = logs.reduce((acc, l) => ((acc[l.day] ||= []).push(l), acc), {});
  const notes = notesOf(id);
  return `<a class="backlink" href="#/projekte">${icon("back")}Alle Projekte</a>
  <header class="pd-head">
    <span class="pd-dot" style="background:${catColor(p)}"></span>
    <input class="pd-title" data-pf="name" value="${esc(p.name)}" aria-label="Projektname" maxlength="80">
  </header>
  <div class="pd-tags">
    <label class="pill-select">${icon("folder")}<select data-pf="category" aria-label="Kategorie">${cats().map((c) => `<option value="${esc(c.key)}" ${p.category === c.key ? "selected" : ""}>${esc(c.name)}</option>`).join("")}${cats().some((c) => c.key === p.category) ? "" : `<option selected value="${esc(p.category || "")}">Ohne Kategorie</option>`}</select></label>
    <label class="pill-select k-${st.kind}"><span class="sdot"></span><select data-pf="status" aria-label="Status">${stats().map((s) => `<option value="${esc(s.key)}" ${p.status === s.key ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
  </div>

  <div class="pd-grid">
    <section class="glass pd-card pd-main">
      <h2 class="label">Grundablauf</h2>
      <textarea data-pf="summary" rows="3" placeholder="Worum geht es, und wie läuft das Projekt grob ab?">${esc(p.summary || "")}</textarea>
      <h2 class="label">Nächster Schritt</h2>
      <input data-pf="next_step" value="${esc(p.next_step || "")}" placeholder="Ein Satz: Was kommt als Nächstes?" maxlength="200">
      <h2 class="label">Ziele <span class="cnt">${goalProgress(id)}</span></h2>
      <ul class="goals">${goals.map((g) => `<li class="${g.done_at ? "done" : ""}">
        <button type="button" class="chk" data-act="goal-toggle" data-id="${g.id}" role="checkbox" aria-checked="${!!g.done_at}" aria-label="${esc(g.title)}">${icon(g.done_at ? "circleCheck" : "circle")}</button>
        <input data-gf="title" data-id="${g.id}" value="${esc(g.title)}" aria-label="Ziel">
        <input type="date" data-gf="target_date" data-id="${g.id}" value="${g.target_date || ""}" aria-label="Zieldatum" class="${g.target_date && !g.done_at && g.target_date < today() ? "late" : ""}">
        <button type="button" class="icon-btn" data-act="goal-del" data-id="${g.id}" aria-label="Ziel löschen">${icon("x")}</button></li>`).join("")}</ul>
      <form class="tadd mini" data-form="goal-add">${icon("plus")}<input name="title" placeholder="Ziel oder Zwischenziel" maxlength="200" aria-label="Neues Ziel"></form>
    </section>

    <section class="glass pd-card">
      <h2 class="label">Links</h2>
      <ul class="plinks">${(p.links || []).map((l, i) => `<li><span class="ltype mono">${esc(linkTypeName(l.type))}</span><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title || l.url)}${icon("arrow")}</a><button type="button" class="icon-btn" data-act="link-del" data-i="${i}" aria-label="Link entfernen">${icon("x")}</button></li>`).join("") || `<li class="empty-row">Noch keine Links.</li>`}</ul>
      <form class="link-add" data-form="link-add">
        <select name="type" aria-label="Art des Links">${LINK_TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>
        <input name="title" placeholder="Titel" maxlength="80" aria-label="Titel">
        <input name="url" type="url" placeholder="https://…" required aria-label="Adresse">
        <button type="submit" class="btn sm">Hinzufügen</button>
      </form>
      ${(p.links || []).some((l) => /github\.com\/[^/]+\/[^/#?]+/i.test(l.url || "")) ? `<p class="hint sm">${icon("info")}Commits landen automatisch im Logbuch, wenn das Repository die Datei <code>.github/workflows/hub-logbuch.yml</code> enthält (Vorlage im Repository getcoal.com).</p>` : ""}
      <h2 class="label">Verknüpfte Projekte</h2>
      <div class="pchips">${nb.map((n) => `<span class="pchip"><i style="background:${catColor(n)}"></i><a href="#/projekte/${n.id}">${esc(n.name)}</a><button type="button" data-act="edge-del" data-id="${n.id}" aria-label="Verknüpfung zu ${esc(n.name)} entfernen">${icon("x")}</button></span>`).join("")}
        ${others.length ? `<label class="pill-select add">${icon("plus")}<select data-act="edge-add" aria-label="Projekt verknüpfen"><option value="">Verknüpfen …</option>${others.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join("")}</select></label>` : ""}
      </div>
    </section>

    <section class="glass pd-card">
      <h2 class="label">To-dos <span class="cnt">${tlist.length} offen${doneT.length ? ` · ${doneT.length} erledigt` : ""}</span></h2>
      ${tlist.length ? `<ul class="tlist">${tlist.map((t) => todos.row(t)).join("")}</ul>` : `<p class="tempty">Nichts offen.</p>`}
      <form class="tadd mini" data-form="todo-add" data-ctx="project" data-project="${id}">${icon("plus")}<input name="title" placeholder="To-do für ${esc(p.name)}" maxlength="300" aria-label="Neues To-do"></form>
    </section>

    <section class="glass pd-card">
      <h2 class="label">Arbeitstage</h2>
      <div class="work">
        ${monthGrid(id)}
        <div class="wsum">${workTotals(id).map(([k, v]) => `<div><span class="label">${k}</span><b>${v ? minutesText(v) : "–"}</b></div>`).join("")}<p class="hint mono">ca., aus dem Logbuch</p></div>
      </div>
    </section>

    <section class="glass pd-card wide">
      <h2 class="label">Logbuch</h2>
      ${logs.length ? `<ol class="logs">${Object.entries(byDay).map(([day, ls]) => `<li><span class="lday mono">${niceDate(day)}</span><div>${ls.map((l) => `<p><span>${esc(l.text)}</span><span class="lmeta mono">${l.minutes ? "ca. " + minutesText(l.minutes) + " · " : ""}${l.source === "claude" ? "Claude" : l.source === "github" ? "GitHub" : "manuell"}<button type="button" class="icon-btn" data-act="log-del" data-id="${l.id}" aria-label="Eintrag löschen">${icon("x")}</button></span></p>`).join("")}</div></li>`).join("")}</ol>` : `<p class="tempty">Noch keine Einträge. Claude trägt nach jeder Arbeitssitzung eine Zeile ein.</p>`}
      <form class="log-add" data-form="log-add">
        <input name="text" placeholder="Ausnahmsweise von Hand: was gemacht?" maxlength="300" aria-label="Logbuch-Eintrag" required>
        <input name="minutes" type="number" min="0" step="5" placeholder="Min." aria-label="Minuten">
        <input name="day" type="date" value="${today()}" aria-label="Tag">
        <button type="submit" class="btn sm">Eintragen</button>
      </form>
    </section>

    <section class="glass pd-card wide">
      <h2 class="label">Notizen</h2>
      ${notes.length ? `<ul class="pnotes">${notes.map((n) => `<li><span class="lday mono">${niceDate(n.created_at.slice(0, 10))} · ${n.created_at.slice(11, 16) ? new Date(n.created_at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : ""}</span>
        <textarea data-nf="body" data-id="${n.id}" rows="${Math.min(8, Math.max(1, (n.body.match(/\n/g) || []).length + 1))}" aria-label="Notiz">${esc(n.body)}</textarea>
        <button type="button" class="icon-btn" data-act="note-del" data-id="${n.id}" aria-label="Notiz löschen">${icon("trash")}</button></li>`).join("")}</ul>` : `<p class="tempty">Noch keine Notizen.</p>`}
      <form class="note-add" data-form="note-add"><textarea name="body" rows="2" placeholder="Notiz schreiben …" aria-label="Neue Notiz"></textarea><button type="submit" class="btn sm">Hinzufügen</button></form>
    </section>
  </div>
  <div class="pd-foot"><button type="button" class="btn ${ui.confirmDel ? "danger" : ""}" data-act="proj-del">${icon("trash")}${ui.confirmDel ? "Wirklich löschen? To-dos bleiben, verlieren aber das Projekt." : "Projekt löschen"}</button></div>`;
}

/* ---------- Ansicht ---------- */
export function view(sub) {
  if (!db.loaded) return `<p class="tempty">Lädt …</p>`;
  if (sub) return detailView(sub);
  ui.confirmDel = false;
  return head() + (ui.view === "liste" ? listView() : ui.view === "board" ? boardView() : graphView());
}
export function mount(sub) {
  if (sub) return;
  if (ui.view === "graph") mountGraph();
  if (ui.view === "board") mountBoard();
}

/* ---------- Startseite ---------- */
export function homePanel() {
  if (!db.loaded) return `<p class="empty">Lädt …</p>`;
  const act = sortedProjects().filter((p) => statusOf(p).kind === "aktiv");
  if (!act.length) return `<p class="empty">Gerade ist kein Projekt aktiv.<small>Status im Projekt-Modul setzen.</small></p>`;
  return `<ul class="hproj">${act.slice(0, 6).map((p) => `<li><a href="#/projekte/${p.id}"><i style="background:${catColor(p)}"></i><span class="hp-name">${esc(p.name)}</span><span class="hp-next">${esc(p.next_step || "Nächster Schritt fehlt")}</span></a></li>`).join("")}</ul>
    ${act.length > 6 ? `<a class="more" href="#/projekte">${act.length - 6} weitere</a>` : ""}`;
}

/* ---------- Ereignisse ---------- */
const timers = {};
const debounce = (key, fn, ms = 450) => { clearTimeout(timers[key]); timers[key] = setTimeout(fn, ms); };

export async function onClick(b, sub) {
  const act = b.dataset.act, id = b.dataset.id;
  if (act === "proj-view") { setView(b.dataset.v); ui.connect = false; ui.connectFrom = null; return "render"; }
  if (act === "proj-boardby") { ui.boardBy = b.dataset.v; return "render"; }
  if (act === "proj-open") { location.hash = `#/projekte/${id}`; return; }
  if (act === "proj-zoom") { const svg = $("[data-graph]"), r = svg.getBoundingClientRect(); zoomAt(svg, r.left + r.width / 2, r.top + r.height / 2, Number(b.dataset.d)); return; }
  if (act === "proj-fit") { fit($("[data-graph]")); applyTransform($("[data-graph]")); return; }
  if (act === "proj-connect") { ui.connect = !ui.connect; ui.connectFrom = null; return "render"; }
  if (act === "proj-month") { const m = ui.month || today().slice(0, 7); const d = parseYmd(m + "-01"); d.setMonth(d.getMonth() + Number(b.dataset.d)); ui.month = ymd(d).slice(0, 7); return "render"; }
  if (act === "goal-toggle") { const g = db.projectGoals.find((x) => x.id === id); if (g) await update("projectGoals", id, { done_at: g.done_at ? null : new Date().toISOString() }); return; }
  if (act === "goal-del") { const row = await remove("projectGoals", id); if (row) toast("Ziel gelöscht", { label: "Rückgängig", run: () => restore("projectGoals", row) }); return; }
  if (act === "link-del") { const p = db.projects.find((x) => x.id === sub); const links = [...(p.links || [])]; links.splice(Number(b.dataset.i), 1); await update("projects", sub, { links }); return; }
  if (act === "edge-del") { const e = edgeBetween(sub, id); if (e) await remove("projectEdges", e.id); return; }
  if (act === "log-del") { const row = await remove("projectLogs", id); if (row) toast("Eintrag gelöscht", { label: "Rückgängig", run: () => restore("projectLogs", row) }); return; }
  if (act === "note-del") { const row = await remove("notes", id); if (row) toast("Notiz gelöscht", { label: "Rückgängig", run: () => restore("notes", row) }); return; }
  if (act === "proj-del") {
    if (!ui.confirmDel) { ui.confirmDel = true; return "render"; }
    ui.confirmDel = false;
    const p = db.projects.find((x) => x.id === sub);
    await remove("projects", sub);
    db.todos.forEach((t) => { if (t.project_id === sub) t.project_id = null; });
    db.projectEdges = db.projectEdges.filter((e) => e.a !== sub && e.b !== sub);
    location.hash = "#/projekte";
    toast(`„${p?.name || "Projekt"}“ gelöscht`);
  }
}
export async function onChange(el, sub) {
  if (el.dataset.act === "proj-sort") { ui.sort = el.value; return "render"; }
  if (el.dataset.act === "edge-add" && el.value) { await insert("projectEdges", { a: sub, b: el.value }); return; }
  if (el.dataset.pf && ["category", "status"].includes(el.dataset.pf)) { await update("projects", sub, { [el.dataset.pf]: el.value }); return; }
  if (el.dataset.gf === "target_date") { await update("projectGoals", el.dataset.id, { target_date: el.value || null }); return; }
}
export function onInput(el, sub) {
  if (el.dataset.pf && ["name", "summary", "next_step"].includes(el.dataset.pf)) {
    const f = el.dataset.pf, v = el.value;
    debounce("p" + f, () => { if (f === "name" && !v.trim()) return; update("projects", sub, { [f]: f === "name" ? v.trim() : v.trim() ? v : null }); });
    return true;
  }
  if (el.dataset.gf === "title") { const v = el.value.trim(), id = el.dataset.id; debounce("g" + id, () => v && update("projectGoals", id, { title: v })); return true; }
  if (el.dataset.nf === "body") { const v = el.value, id = el.dataset.id; debounce("n" + id, () => update("notes", id, { body: v })); return true; }
}
export async function onSubmit(form, sub) {
  const f = form.dataset.form;
  if (f === "proj-new") {
    const input = form.querySelector("input"), name = input.value.trim();
    if (!name) return;
    input.value = "";
    const startStatus = stats().find((s) => s.key === "idee")?.key || stats()[0]?.key || "idee";
    const created = await insert("projects", { name, category: cats()[0]?.key || null, status: startStatus, links: [], sort: Math.max(0, ...db.projects.map((p) => p.sort || 0)) + 1 });
    if (created) location.hash = `#/projekte/${created.id}`;
    return;
  }
  if (f === "goal-add") {
    const input = form.querySelector("input"), title = input.value.trim();
    if (!title) return;
    input.value = "";
    await insert("projectGoals", { project_id: sub, title, sort: Math.max(0, ...goalsOf(sub).map((g) => g.sort || 0)) + 1 });
    return 'form[data-form="goal-add"] input';
  }
  if (f === "link-add") {
    const url = form.url.value.trim();
    if (!/^https?:\/\/|^obsidian:\/\//i.test(url)) { toast("Bitte eine vollständige Adresse eingeben (https://…)"); return; }
    const p = db.projects.find((x) => x.id === sub);
    await update("projects", sub, { links: [...(p.links || []), { type: form.type.value, title: form.title.value.trim() || null, url }] });
    return;
  }
  if (f === "log-add") {
    const text = form.text.value.trim();
    if (!text) return;
    const minutes = form.minutes.value ? Math.max(0, Math.round(Number(form.minutes.value))) : null;
    await insert("projectLogs", { project_id: sub, day: form.day.value || today(), text, minutes, source: "manuell" });
    return;
  }
  if (f === "note-add") {
    const body = form.body.value.trim();
    if (!body) return;
    await insert("notes", { project_id: sub, title: null, body });
    return 'form[data-form="note-add"] textarea';
  }
}

/* ---------- Einstellungen: Kategorien und Status ---------- */
export function settingsSection() {
  const used = (field, key) => db.projects.some((p) => p[field] === key);
  const row = (kind, x, i, n) => `<li>
    ${kind === "cat" ? `<label class="cswatch" style="--s:${colorHex(x.color)}"><span class="sr-only">Farbe</span><select data-act="pset-color" data-i="${i}">${PALETTE.map((p) => `<option value="${p.key}" ${p.key === x.color ? "selected" : ""}>${p.name}</option>`).join("")}</select></label>` : `<span class="sdot k-${x.kind}"></span>`}
    <input value="${esc(x.name)}" data-act="pset-name" data-kind="${kind}" data-i="${i}" maxlength="30" aria-label="Name">
    <span class="tymv">
      <button type="button" class="icon-btn" data-act="pset-move" data-kind="${kind}" data-i="${i}" data-dir="-1" aria-label="Nach oben" ${i === 0 ? "disabled" : ""}>${icon("up")}</button>
      <button type="button" class="icon-btn" data-act="pset-move" data-kind="${kind}" data-i="${i}" data-dir="1" aria-label="Nach unten" ${i === n - 1 ? "disabled" : ""}>${icon("down")}</button>
      <button type="button" class="icon-btn" data-act="pset-del" data-kind="${kind}" data-i="${i}" aria-label="Löschen" ${used(kind === "cat" ? "category" : "status", x.key) || n <= 1 ? "disabled title='Wird noch verwendet'" : ""}>${icon("trash")}</button>
    </span></li>`;
  return `<section class="glass">
    <h2>Projekt-Kategorien</h2>
    <p class="hint">Die Farbe einer Kategorie ist die Farbe der Projekte im Graph. Löschen geht nur, wenn kein Projekt sie nutzt.</p>
    <ul class="tylist">${cats().map((c, i, a) => row("cat", c, i, a.length)).join("")}</ul>
    <form class="tadd mini" data-form="pset-add" data-kind="cat">${icon("plus")}<input name="title" placeholder="Neue Kategorie" maxlength="30" aria-label="Neue Kategorie"></form>
  </section>
  <section class="glass">
    <h2>Projekt-Status</h2>
    <p class="hint">Reihenfolge = Spalten im Board. Neue Status zählen als offen.</p>
    <ul class="tylist">${stats().map((s, i, a) => row("st", s, i, a.length)).join("")}</ul>
    <form class="tadd mini" data-form="pset-add" data-kind="st">${icon("plus")}<input name="title" placeholder="Neuer Status" maxlength="30" aria-label="Neuer Status"></form>
  </section>`;
}
const slug = (s) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "x";
export function onSettings(el, type, save) {
  const kind = el.dataset.kind, i = Number(el.dataset.i);
  const listKey = kind === "cat" ? "projectCategories" : "projectStatuses";
  const list = state.settings[listKey];
  if (type === "input" && el.dataset.act === "pset-name") { const v = el.value.trim(); if (v) { list[i] = { ...list[i], name: v }; debounce("ps" + kind + i, save, 500); } return; }
  if (type === "change" && el.dataset.act === "pset-color") { state.settings.projectCategories[i] = { ...state.settings.projectCategories[i], color: el.value }; save(); return "render"; }
  if (type === "click" && el.dataset.act === "pset-move") { const j = i + Number(el.dataset.dir); if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; save(); return "render"; }
  if (type === "click" && el.dataset.act === "pset-del") { list.splice(i, 1); save(); return "render"; }
}
export function onSettingsAdd(form, save) {
  const input = form.querySelector("input"), name = input.value.trim();
  if (!name) return;
  input.value = "";
  const kind = form.dataset.kind;
  const listKey = kind === "cat" ? "projectCategories" : "projectStatuses";
  let key = slug(name); const list = state.settings[listKey];
  while (list.some((x) => x.key === key)) key += "-2";
  list.push(kind === "cat" ? { key, name, color: "weiss" } : { key, name, kind: "offen" });
  save();
}

/* Kennzahl für das Dashboard */
export function dashCount() {
  if (!db.loaded) return null;
  return { active: sortedProjects().filter((p) => statusOf(p).kind === "aktiv").length, total: db.projects.length };
}
