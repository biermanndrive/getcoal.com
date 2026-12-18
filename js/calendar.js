// Kalender-Modul: Termine aus Apple Kalender (Abgleich über die Edge Function „calendar-sync“),
// Ansichten Tag / Woche / Monat / Liste, eigene To-do-Ebene (nur im Hub), Termine anlegen und bearbeiten.
import { icon } from "./icons.js";
import { db, insert, update, remove, restore, syncCalendar, isSyncing } from "./data.js";
import { $, esc, state, PREVIEW, today, addDays, parseYmd, ymd, hm, WD, WDS, MON, MONS, toast } from "./core.js";
import { evStart, evEnd, evDay, calOf, calColor, evColor, eventsOn, timeLabel, todosOfEvent, hhmm, termDay } from "./cal-util.js";

const H = 48; // Höhe einer Stunde im Raster (px)
const narrow = () => matchMedia("(max-width: 760px)").matches;
const ui = { view: null, cursor: today(), lastSub: null, scrollTop: null, synced: false };
const VIEWS = [["tag", "Tag"], ["woche", "Woche"], ["monat", "Monat"], ["liste", "Liste"]];

/* ---------- Hilfen ---------- */
const weekStart = (d) => addDays(d, -((parseYmd(d).getDay() + 6) % 7));
function isoWeek(d) {
  const x = parseYmd(d); x.setDate(x.getDate() + 3 - ((x.getDay() + 6) % 7));
  const w1 = new Date(x.getFullYear(), 0, 4);
  return 1 + Math.round(((x - w1) / 864e5 - 3 + ((w1.getDay() + 6) % 7)) / 7);
}
const addMonths = (d, n) => { const x = parseYmd(d); x.setDate(1); x.setMonth(x.getMonth() + n); return ymd(x); };
const showTodos = () => state.settings.calTodos !== false;
const minutesOf = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const sortedCals = () => [...db.calendars].sort((a, b) => (a.is_system ? 1 : 0) - (b.is_system ? 1 : 0) || a.sort - b.sort);
const notConfigured = () => !PREVIEW && (!db.syncState || db.syncState.last_error === "not_configured");

function daysOfView() {
  if (ui.view === "tag") return [ui.cursor];
  if (ui.view === "woche") {
    const n = narrow() ? 3 : 7, s = narrow() ? ui.cursor : weekStart(ui.cursor);
    return Array.from({ length: n }, (_, i) => addDays(s, i));
  }
  return [];
}

/** To-dos der Ebene an einem Tag: mit Uhrzeit (im Raster) und ohne (oben bei „ganztägig“). Termin-To-dos stehen im Termin. */
function todosOn(day) {
  if (!showTodos()) return { timed: [], untimed: [] };
  const timed = [], untimed = [];
  for (const t of db.todos) {
    if (t.mode === "tag" && t.day === day) (t.day_time ? timed : untimed).push({ t, kind: "tag", time: t.day_time });
    if (t.deadline_date === day) (t.deadline_time ? timed : untimed).push({ t, kind: "deadline", time: t.deadline_time });
  }
  return { timed, untimed };
}

function todoPill(x, cls = "") {
  const done = !!x.t.done_at;
  return `<div class="ctd ${done ? "done" : ""} ${x.kind === "deadline" ? "dl" : ""} ${cls}">
    <button type="button" class="ctd-chk" data-act="todo-toggle" data-id="${x.t.id}" role="checkbox" aria-checked="${done}" aria-label="${esc(x.t.title)} ${done ? "wieder öffnen" : "erledigen"}">${icon(done ? "circleCheck" : x.kind === "deadline" ? "flag" : "circle")}</button>
    <button type="button" class="ctd-t" data-act="todo-open" data-id="${x.t.id}">${x.kind === "deadline" ? "bis " : ""}${x.time ? `<b>${hm(x.time)}</b> ` : ""}${esc(x.t.title)}</button>
  </div>`;
}

function evChip(e, day, cls = "cm-ev") {
  const n = showTodos() ? todosOfEvent(e).filter((t) => !t.done_at).length : 0;
  return `<button type="button" class="${cls} ${e.dirty ? "pending" : ""}" data-act="cal-open" data-id="${e.id}" style="--e:${evColor(e)}">
    <i></i>${e.all_day || timeLabel(e, day) === "ganztägig" ? "" : `<b>${timeLabel(e, day).split("–")[0]}</b>`}<span>${esc(e.title || "Ohne Titel")}</span>${n ? `<em>${icon("todos")}${n}</em>` : ""}
  </button>`;
}

/* ---------- Kopfzeile ---------- */
function title() {
  const c = parseYmd(ui.cursor);
  if (ui.view === "tag") return `${WD[c.getDay()]}, ${c.getDate()}. ${MON[c.getMonth()]}`;
  if (ui.view === "monat") return `${MON[c.getMonth()]} ${c.getFullYear()}`;
  if (ui.view === "liste") return `ab ${c.getDate()}. ${MONS[c.getMonth()]} ${c.getFullYear()}`;
  const days = daysOfView(), a = parseYmd(days[0]), b = parseYmd(days[days.length - 1]);
  const range = a.getMonth() === b.getMonth() ? `${a.getDate()}.–${b.getDate()}. ${MONS[b.getMonth()]}` : `${a.getDate()}. ${MONS[a.getMonth()]} – ${b.getDate()}. ${MONS[b.getMonth()]}`;
  return `${range} ${b.getFullYear()}`;
}

function syncChip() {
  const t2 = (long, short) => `<span class="cs-l">${long}</span><span class="cs-s">${short}</span>`;
  if (PREVIEW) return `<span class="csync">${icon("cloudOff")}${t2("Vorschau ohne Abgleich", "Vorschau")}</span>`;
  if (isSyncing()) return `<span class="csync busy">${icon("refresh")}${t2("Gleicht ab …", "Gleicht ab")}</span>`;
  if (notConfigured()) return `<a class="csync warn" href="#/einstellungen">${icon("cloudOff")}${t2("Apple noch nicht verbunden", "Nicht verbunden")}</a>`;
  const s = db.syncState;
  if (s.last_error) return `<button type="button" class="csync warn" data-act="cal-sync" title="${esc(s.last_error)}">${icon("alert")}${t2("Abgleich gestört – erneut versuchen", "Gestört")}</button>`;
  const t = s.last_ok ? new Date(s.last_ok) : null;
  const when = t ? (ymd(t) === today() ? hhmm(t) : `${t.getDate()}. ${MONS[t.getMonth()]} ${hhmm(t)}`) : "–";
  return `<button type="button" class="csync" data-act="cal-sync" title="Jetzt mit Apple abgleichen">${icon("cloud")}${t2("Abgeglichen " + when, when)}</button>`;
}

/* ---------- Ansichten ---------- */
export function view(sub) {
  if (!ui.view) ui.view = narrow() ? "liste" : "woche";
  if (sub && sub !== ui.lastSub && /^\d{4}-\d{2}-\d{2}$/.test(sub)) { ui.cursor = sub; if (ui.view === "monat" || ui.view === "liste") ui.view = "tag"; ui.scrollTop = null; }
  ui.lastSub = sub;
  if (!db.loaded) return `<p class="tempty">Lädt …</p>`;
  const vb = (k, l) => `<button type="button" role="tab" aria-selected="${ui.view === k}" data-act="cal-view" data-v="${k}">${k === "woche" && narrow() ? "3 Tage" : l}</button>`;
  let body = "";
  if (ui.view === "monat") body = monthView();
  else if (ui.view === "liste") body = listView();
  else body = gridView(daysOfView());
  return `
    <header class="mod-head cal-head"><span class="ti">${icon("calendar")}</span><div><h1>Kalender</h1></div>${syncChip()}</header>
    <div class="cbar">
      <div class="cnav">
        <button type="button" class="icon-btn" data-act="cal-prev" aria-label="Zurück">${icon("left")}</button>
        <button type="button" class="btn sm" data-act="cal-today">Heute</button>
        <button type="button" class="icon-btn" data-act="cal-next" aria-label="Weiter">${icon("right")}</button>
        <h2 class="ctitle">${title()}${ui.view === "woche" && !narrow() ? `<span class="label">KW ${isoWeek(ui.cursor)}</span>` : ""}</h2>
      </div>
      <div class="cctl">
        <div class="seg2 small" role="tablist" aria-label="Ansicht">${VIEWS.map(([k, l]) => vb(k, l)).join("")}</div>
        <button type="button" class="fchip" data-act="cal-todos" aria-pressed="${showTodos()}" title="To-dos im Kalender ein- oder ausblenden">${icon("todos")}<span class="cs-l">To-dos</span><span class="sr-only cs-s">To-dos anzeigen</span></button>
        <button type="button" class="btn pri sm" data-act="cal-new" aria-label="Neuer Termin">${icon("plus")}<span class="cs-l">Termin</span></button>
      </div>
    </div>
    ${body}`;
}

function gridView(days) {
  const now = new Date(), nowDay = ymd(now), nowMin = now.getHours() * 60 + now.getMinutes();
  const head = days.map((d) => {
    const x = parseYmd(d);
    return `<button type="button" class="cg-day ${d === nowDay ? "now" : ""}" data-act="cal-goto" data-d="${d}" aria-label="${WD[x.getDay()]}, ${x.getDate()}. ${MON[x.getMonth()]}"><span class="label">${WDS[x.getDay()]}</span><b>${x.getDate()}</b></button>`;
  }).join("");
  const allDay = days.map((d) => {
    const evs = eventsOn(d).filter((e) => e.all_day || timeLabel(e, d) === "ganztägig");
    const td = todosOn(d).untimed;
    return `<div class="cg-allcell" data-d="${d}">${evs.map((e) => evChip(e, d, "cg-allev")).join("")}${td.map((x) => todoPill(x)).join("")}</div>`;
  }).join("");
  const cols = days.map((d) => {
    const segs = [];
    for (const e of eventsOn(d)) {
      if (e.all_day || timeLabel(e, d) === "ganztägig") continue;
      const a = evStart(e), b = evEnd(e);
      const s = ymd(a) === d ? a.getHours() * 60 + a.getMinutes() : 0;
      const en = ymd(b) === d ? b.getHours() * 60 + b.getMinutes() : 1440;
      segs.push({ s, e: Math.max(en, s + 22), real: en, ev: e });
    }
    const laid = layout(segs);
    const evHtml = laid.map((g) => {
      const e = g.ev, n = showTodos() ? todosOfEvent(e).filter((t) => !t.done_at).length : 0;
      const h = Math.max(20, ((g.real - g.s) / 60) * H - 2);
      return `<button type="button" class="cev ${e.dirty ? "pending" : ""} ${h < 40 ? "short" : ""}" data-act="cal-open" data-id="${e.id}"
        style="--e:${evColor(e)};top:${(g.s / 60) * H}px;height:${h}px;left:calc(${(g.col / g.n) * 100}% + 2px);width:calc(${100 / g.n}% - 4px)">
        <span class="cev-t">${esc(e.title || "Ohne Titel")}</span>
        <span class="cev-m">${timeLabel(e, d)}${e.location ? " · " + esc(e.location) : ""}</span>
        ${n ? `<em>${icon("todos")}${n}</em>` : ""}
      </button>`.replace('class="cev ', `class="cev ${n ? "has-td " : ""}`);
    }).join("");
    const td = todosOn(d).timed.map((x) => `<div class="ctd-at" style="top:${(minutesOf(x.time) / 60) * H}px">${todoPill(x, "mini")}</div>`).join("");
    const line = d === nowDay ? `<div class="cnow" style="top:${(nowMin / 60) * H}px"></div>` : "";
    return `<div class="cg-col ${d === nowDay ? "now" : ""}" data-d="${d}">${evHtml}${td}${line}</div>`;
  }).join("");
  const hours = Array.from({ length: 24 }, (_, h) => `<span style="top:${h * H}px">${h ? String(h).padStart(2, "0") + ":00" : ""}</span>`).join("");
  return `<section class="cgrid glass" style="--days:${days.length};--h:${H}px">
    <div class="cg-head"><div class="cg-gut"></div>${head}</div>
    <div class="cg-all"><div class="cg-gut label">ganzt.</div>${allDay}</div>
    <div class="cg-scroll" id="cg-scroll"><div class="cg-body" style="height:${24 * H}px"><div class="cg-hours">${hours}</div>${cols}</div></div>
  </section>`;
}

/** Überlappende Termine nebeneinander anordnen. */
function layout(segs) {
  segs.sort((a, b) => a.s - b.s || b.e - a.e);
  const out = []; let cluster = [], end = -1;
  const flush = () => {
    const cols = [];
    for (const g of cluster) { let i = cols.findIndex((x) => x <= g.s); if (i < 0) { i = cols.length; cols.push(0); } cols[i] = g.e; g.col = i; }
    cluster.forEach((g) => (g.n = cols.length)); out.push(...cluster); cluster = [];
  };
  for (const g of segs) { if (cluster.length && g.s >= end) { flush(); end = -1; } cluster.push(g); end = Math.max(end, g.e); }
  if (cluster.length) flush();
  return out;
}

function monthView() {
  const first = parseYmd(ui.cursor); first.setDate(1);
  const start = weekStart(ymd(first)), month = first.getMonth(), nowDay = today();
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = addDays(start, i), x = parseYmd(d);
    const evs = eventsOn(d).sort((a, b) => (b.all_day ? 1 : 0) - (a.all_day ? 1 : 0) || evStart(a) - evStart(b));
    const td = showTodos() ? [...todosOn(d).untimed, ...todosOn(d).timed] : [];
    const items = [...evs.map((e) => evChip(e, d)), ...td.map((x2) => todoPill(x2, "mini"))];
    const max = 4, more = items.length - max;
    return `<div class="cm-cell ${x.getMonth() !== month ? "other" : ""} ${d === nowDay ? "now" : ""}" data-d="${d}">
      <button type="button" class="cm-num" data-act="cal-goto" data-d="${d}" aria-label="${x.getDate()}. ${MON[x.getMonth()]}">${x.getDate()}</button>
      ${items.slice(0, more > 0 ? max - 1 : max).join("")}
      ${more > 0 ? `<button type="button" class="cm-more" data-act="cal-goto" data-d="${d}">+${more + 1} weitere</button>` : ""}
    </div>`;
  }).join("");
  return `<section class="cmonth glass">
    <div class="cm-head">${["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((w) => `<span class="label">${w}</span>`).join("")}</div>
    <div class="cm-grid">${cells}</div>
  </section>`;
}

function listView() {
  const out = [];
  for (let i = 0; i < 21; i++) {
    const d = addDays(ui.cursor, i), x = parseYmd(d);
    const evs = eventsOn(d).sort((a, b) => (b.all_day ? 1 : 0) - (a.all_day ? 1 : 0) || evStart(a) - evStart(b));
    const td = todosOn(d);
    const tds = [...td.untimed, ...td.timed.sort((a, b) => a.time.localeCompare(b.time))];
    if (!evs.length && !tds.length) continue;
    out.push(`<section class="cl-day ${d === today() ? "now" : ""}">
      <h3><button type="button" data-act="cal-goto" data-d="${d}"><span class="label">${WDS[x.getDay()]}</span>${x.getDate()}. ${MONS[x.getMonth()]}${d === today() ? `<em>Heute</em>` : ""}</button></h3>
      <ul>${evs.map((e) => listRow(e, d)).join("")}${tds.map((t2) => `<li class="cl-td">${todoPill(t2)}</li>`).join("")}</ul>
    </section>`);
  }
  return `<div class="clist">${out.join("") || `<p class="tempty">In den nächsten drei Wochen steht nichts an. Neue Termine legst du oben mit „Termin“ an.</p>`}</div>`;
}

function listRow(e, d) {
  const linked = showTodos() ? todosOfEvent(e) : [];
  return `<li class="cl-ev glass ${e.dirty ? "pending" : ""}" style="--e:${evColor(e)}">
    <button type="button" class="cl-main" data-act="cal-open" data-id="${e.id}">
      <span class="cl-time">${timeLabel(e, d)}</span>
      <span class="cl-t">${esc(e.title || "Ohne Titel")}</span>
      <span class="cl-m">${esc(calOf(e)?.name || "System")}${e.location ? ` · ${esc(e.location)}` : ""}${e.recurring ? ` · ${icon("repeat")}` : ""}</span>
    </button>
    ${linked.length ? `<div class="cl-todos">${linked.map((t) => todoPill({ t, kind: "termin" }, "mini")).join("")}</div>` : ""}
  </li>`;
}

/* ---------- Startseite: „Termine heute“ ---------- */
export function homePanel() {
  if (!db.loaded) return `<p class="empty">Lädt …</p>`;
  const d = today();
  const evs = eventsOn(d).sort((a, b) => (b.all_day ? 1 : 0) - (a.all_day ? 1 : 0) || evStart(a) - evStart(b));
  const hint = notConfigured() ? `<small>Der Apple Kalender ist noch nicht verbunden – Anleitung in den Einstellungen.</small>` : "";
  if (!evs.length) return `<p class="empty">Heute stehen keine Termine an.${hint || "<small>Neue Termine legst du im Kalender an.</small>"}</p>`;
  const now = new Date();
  const shown = evs.slice(0, 6);
  return `<ul class="chome">${shown.map((e) => `<li class="${!e.all_day && evEnd(e) < now ? "past" : ""}" style="--e:${evColor(e)}">
      <a href="#/kalender/${d}"><i></i><span class="ch-time">${timeLabel(e, d)}</span><span class="ch-t">${esc(e.title || "Ohne Titel")}</span>${e.location ? `<span class="ch-m">${esc(e.location)}</span>` : ""}</a>
    </li>`).join("")}</ul>${evs.length > shown.length ? `<a class="more" href="#/kalender">${evs.length - shown.length} weitere</a>` : ""}${hint ? `<p class="empty">${hint}</p>` : ""}`;
}

/* ---------- Einstellungen ---------- */
export function settingsSection() {
  const cals = sortedCals();
  const steps = `<ol class="csteps">
      <li>Auf <b>account.apple.com</b> anmelden → „Anmeldung und Sicherheit“ → <b>App-spezifische Passwörter</b> → neues Passwort mit dem Namen „coal Hub“ erstellen.</li>
      <li>Im Supabase-Projekt „Productivity System“ unter Edge Functions → Secrets zwei Werte eintragen: <code>APPLE_ID</code> (deine Apple-ID-E-Mail) und <code>APPLE_APP_PASSWORD</code> (das neue Passwort). Das Passwort gehört nur dorthin – nicht in den Chat und nicht in den Browser.</li>
      <li>Hier auf „Jetzt abgleichen“ tippen. Danach gleicht der Hub alle 10 Minuten von selbst ab und legt in Apple den Kalender „System“ für neue Termine an.</li>
    </ol>`;
  return `<section class="glass">
    <h2>Kalender</h2>
    ${PREVIEW ? `<p class="hint">In der Vorschau gibt es keinen Abgleich. Die Kalender unten sind Beispiele.</p>`
      : notConfigured() ? `<p class="hint">Der Apple Kalender ist noch nicht verbunden. So geht es:</p>${steps}`
      : `<p class="hint">Verbunden mit Apple Kalender. ${db.syncState?.last_error ? `Letzter Fehler: ${esc(db.syncState.last_error)}` : ""}</p>`}
    ${!PREVIEW ? `<div class="row-end" style="justify-content:flex-start;margin-bottom:12px"><button type="button" class="btn sm" data-act="cal-sync">${icon("refresh")}Jetzt abgleichen</button>${syncChip()}</div>` : ""}
    <label class="ctoggle"><input type="checkbox" data-act="cal-todos-set" ${showTodos() ? "checked" : ""}> To-dos im Kalender anzeigen (Tag-To-dos, Deadlines, Termin-To-dos – nur im Hub, nicht in Apple)</label>
    ${cals.length ? `<p class="hint">Ausgeblendete Kalender verschwinden nur im Hub; in Apple bleibt alles.</p>
      <ul class="ccals">${cals.map((c) => `<li style="--e:${calColor(c)}"><i></i><span>${esc(c.name)}${c.is_system ? ` <small class="label">neue Termine</small>` : ""}</span>
        <button type="button" class="icon-btn" data-act="cal-vis" data-id="${c.id}" aria-pressed="${c.visible !== false}" aria-label="${esc(c.name)} ${c.visible !== false ? "ausblenden" : "einblenden"}">${icon(c.visible !== false ? "eye" : "eyeOff")}</button></li>`).join("")}</ul>`
      : !PREVIEW && !notConfigured() ? `<p class="hint">Die Kalender erscheinen nach dem ersten Abgleich.</p>` : ""}
  </section>`;
}

/* ---------- Termin bearbeiten ---------- */
let draft = null, confirmDel = false;
const roundHalf = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() < 30 ? 30 : 60, 0, 0); return x; };

function newDraft(day = null, minutes = null) {
  let start;
  if (day && minutes != null) { start = parseYmd(day); start.setMinutes(Math.floor(minutes / 30) * 30); }
  else if (day && day !== today()) { start = parseYmd(day); start.setHours(9, 0, 0, 0); }
  else start = roundHalf(new Date());
  const end = new Date(+start + 3600e3);
  const system = db.calendars.find((c) => c.is_system);
  return { id: null, title: "", calendar_id: system?.id || null, all_day: false, sd: ymd(start), st: hhmm(start), ed: ymd(end), et: hhmm(end), location: "", notes: "", recurring: false, href: null };
}
function draftFrom(e) {
  const a = evStart(e), b = evEnd(e);
  return { id: e.id, title: e.title || "", calendar_id: e.calendar_id, all_day: e.all_day, sd: ymd(a), st: e.all_day ? "09:00" : hhmm(a),
    ed: e.all_day ? addDays(e.end_date || addDays(e.start_date, 1), -1) : ymd(b), et: e.all_day ? "10:00" : hhmm(b),
    location: e.location || "", notes: e.notes || "", recurring: e.recurring, href: e.href, uid: e.uid, instance: e.instance };
}

function editorHtml() {
  const d = draft, ro = d.recurring;
  const cals = sortedCals();
  const calOpts = cals.length ? cals.map((c) => `<option value="${c.id}" ${d.calendar_id === c.id ? "selected" : ""}>${esc(c.name)}${c.is_system ? " (neue Termine)" : ""}</option>`).join("")
    : `<option value="">System (wird beim ersten Abgleich in Apple angelegt)</option>`;
  const e = d.id ? db.events.find((x) => x.id === d.id) : null;
  const linked = e ? todosOfEvent(e) : [];
  const openTodos = db.todos.filter((t) => !t.done_at && !linked.includes(t)).sort((a, b) => a.title.localeCompare(b.title, "de"));
  const bad = !d.all_day ? new Date(`${d.ed}T${d.et}`) < new Date(`${d.sd}T${d.st}`) : d.ed < d.sd;
  return `<div class="ed-head"><h2>${d.id ? (ro ? "Termin" : "Termin bearbeiten") : "Neuer Termin"}</h2><button type="button" class="icon-btn" data-act="ce-close" aria-label="Schließen">${icon("x")}</button></div>
    ${ro ? `<p class="warn">${icon("repeat")} Wiederholender Termin – Zeit und Titel änderst du in Apple Kalender. To-dos kannst du hier verknüpfen.</p>` : ""}
    <label class="field"><span>Titel</span><input data-f="title" value="${esc(d.title)}" maxlength="300" placeholder="Was steht an?" ${ro ? "disabled" : ""}></label>
    <label class="field"><span>Kalender</span><select data-f="calendar_id" ${ro || (d.id && d.href) ? "disabled" : ""}>${calOpts}</select></label>
    ${d.id && d.href && !ro ? `<p class="hint sm">Den Kalender eines Termins änderst du in Apple Kalender.</p>` : ""}
    <div class="field"><span>Zeit</span><div class="seg" role="radiogroup">
      <button type="button" role="radio" aria-checked="${!d.all_day}" data-act="ce-allday" data-v="0" ${ro ? "disabled" : ""}>Mit Uhrzeit</button>
      <button type="button" role="radio" aria-checked="${d.all_day}" data-act="ce-allday" data-v="1" ${ro ? "disabled" : ""}>Ganztägig</button></div></div>
    <div class="ed-grid"><label class="field"><span>Beginn</span><input type="date" data-f="sd" value="${d.sd}" ${ro ? "disabled" : ""}></label>
      ${d.all_day ? "" : `<label class="field"><span>Uhrzeit</span><input type="time" data-f="st" value="${d.st}" ${ro ? "disabled" : ""}></label>`}</div>
    <div class="ed-grid"><label class="field"><span>Ende</span><input type="date" data-f="ed" value="${d.ed}" ${ro ? "disabled" : ""}></label>
      ${d.all_day ? "" : `<label class="field"><span>Uhrzeit</span><input type="time" data-f="et" value="${d.et}" ${ro ? "disabled" : ""}></label>`}</div>
    ${bad ? `<p class="warn">Das Ende liegt vor dem Beginn.</p>` : ""}
    <label class="field"><span>Ort</span><input data-f="location" value="${esc(d.location)}" maxlength="300" placeholder="optional" ${ro ? "disabled" : ""}></label>
    <label class="field"><span>Notizen</span><textarea data-f="notes" rows="3" placeholder="optional" ${ro ? "disabled" : ""}>${esc(d.notes)}</textarea></label>
    ${e ? `<div class="field"><span>To-dos zu diesem Termin</span>
      ${linked.length ? `<ul class="ce-todos">${linked.map((t) => `<li class="${t.done_at ? "done" : ""}">
          <button type="button" class="ctd-chk" data-act="ce-todo-toggle" data-id="${t.id}" role="checkbox" aria-checked="${!!t.done_at}" aria-label="${esc(t.title)} erledigen">${icon(t.done_at ? "circleCheck" : "circle")}</button>
          <span>${esc(t.title)}</span>
          <button type="button" class="icon-btn" data-act="ce-unlink" data-id="${t.id}" aria-label="Verknüpfung mit ${esc(t.title)} lösen">${icon("x")}</button></li>`).join("")}</ul>` : `<p class="hint sm">Noch keine To-dos verknüpft.</p>`}
      <div class="ce-add"><input data-f="newtodo" placeholder="Neues To-do für diesen Termin" maxlength="300" aria-label="Neues To-do für diesen Termin"><button type="button" class="btn sm" data-act="ce-todo-new">${icon("plus")}Anlegen</button></div>
      ${openTodos.length ? `<select data-f="linktodo" aria-label="Vorhandenes To-do verknüpfen"><option value="">Vorhandenes To-do verknüpfen …</option>${openTodos.map((t) => `<option value="${t.id}">${esc(t.title)}</option>`).join("")}</select>` : ""}
    </div>` : `<p class="hint sm">To-dos verknüpfst du, sobald der Termin angelegt ist.</p>`}
    ${!PREVIEW && notConfigured() ? `<p class="hint sm">${icon("cloudOff")} Apple ist noch nicht verbunden. Der Termin wird gespeichert und beim ersten Abgleich in Apple eingetragen.</p>` : ""}
    <div class="ed-foot">
      ${d.id && !ro ? `<button type="button" class="btn ${confirmDel ? "danger" : ""}" data-act="ce-delete">${icon("trash")}${confirmDel ? "Wirklich löschen?" : "Löschen"}</button>` : ""}
      <span class="sp"></span>
      <button type="button" class="btn" data-act="ce-close">${ro ? "Schließen" : "Abbrechen"}</button>
      ${ro ? "" : `<button type="button" class="btn pri" data-act="ce-save" ${bad ? "disabled" : ""}>${d.id ? "Sichern" : "Anlegen"}</button>`}
    </div>`;
}

function renderEditor() {
  const form = $("#cal-editor .editor");
  if (!form) return;
  const a = document.activeElement?.dataset?.f, sel = document.activeElement?.selectionStart;
  form.innerHTML = editorHtml();
  if (a) { const el = form.querySelector(`[data-f="${a}"]`); if (el) { el.focus(); try { if (sel != null) el.setSelectionRange(sel, sel); } catch {} } }
}
export const editorOpen = () => !!$("#cal-editor");
export function refreshEditor() {
  if (!editorOpen() || !draft?.id) return;
  const a = document.activeElement;
  if (a && $("#cal-editor").contains(a) && ["INPUT", "TEXTAREA"].includes(a.tagName)) return;
  if (!db.events.some((x) => x.id === draft.id)) { closeEditor(); return; }
  renderEditor();
}

function openEditor(d) {
  draft = d; confirmDel = false;
  $("#cal-editor")?.remove();
  const bg = document.createElement("div");
  bg.id = "cal-editor"; bg.className = "sheet-bg editor-bg";
  bg.style.setProperty("--accent", getComputedStyle(document.documentElement).getPropertyValue("--accent"));
  bg.innerHTML = `<form class="editor glass" role="dialog" aria-label="Termin" onsubmit="return false"></form>`;
  document.body.append(bg);
  renderEditor();
  const form = bg.querySelector(".editor");
  bg.addEventListener("mousedown", (e) => { if (e.target === bg) closeEditor(); });
  form.addEventListener("input", (e) => { const f = e.target.dataset.f; if (f && f in draft) draft[f] = e.target.value; });
  form.addEventListener("change", onEdChange);
  form.addEventListener("click", onEdClick);
  form.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeEditor();
    if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); if (e.target.dataset.f === "newtodo") addTodo(); else if (!draft.recurring) save(); }
  });
  (draft.id ? form.querySelector("button") : form.querySelector('[data-f="title"]'))?.focus();
}
function closeEditor() { $("#cal-editor")?.remove(); draft = null; }

async function onEdChange(e) {
  const el = e.target, f = el.dataset.f;
  if (!f) return;
  if (f === "linktodo" && el.value) { await link(el.value); renderEditor(); return; }
  if (!(f in draft)) return;
  draft[f] = el.value;
  if (f === "sd" && draft.ed < draft.sd) draft.ed = draft.sd;
  if (f === "st" && draft.sd === draft.ed && draft.et <= draft.st) { const x = new Date(`${draft.sd}T${draft.st}`); x.setHours(x.getHours() + 1); draft.ed = ymd(x); draft.et = hhmm(x); }
  if (["sd", "st", "ed", "et", "calendar_id"].includes(f)) renderEditor();
}
async function onEdClick(e) {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  if (act === "ce-close") closeEditor();
  if (act === "ce-allday") { draft.all_day = b.dataset.v === "1"; renderEditor(); }
  if (act === "ce-save") await save();
  if (act === "ce-delete") {
    if (!confirmDel) { confirmDel = true; renderEditor(); return; }
    await del();
  }
  if (act === "ce-todo-new") await addTodo();
  if (act === "ce-todo-toggle") {
    const { toggleDone } = await import("./todos.js");
    await toggleDone(b.dataset.id); renderEditor();
  }
  if (act === "ce-unlink") {
    const ev = db.events.find((x) => x.id === draft.id);
    const l = db.todoEventLinks.find((x) => x.todo_id === b.dataset.id && x.event_uid === ev.uid && x.event_instance === ev.instance);
    if (l) await remove("todoEventLinks", l.id);
    const t = db.todos.find((x) => x.id === b.dataset.id);
    if (t && t.mode === "termin" && !db.todoEventLinks.some((x) => x.todo_id === t.id)) await update("todos", t.id, { mode: "frei" });
    renderEditor();
  }
}

function rowFromDraft() {
  const d = draft;
  const base = { title: d.title.trim() || "Neuer Termin", location: d.location.trim() || null, notes: d.notes.trim() || null, all_day: d.all_day };
  if (d.all_day) return { ...base, start_at: null, end_at: null, start_date: d.sd, end_date: addDays(d.ed < d.sd ? d.sd : d.ed, 1) };
  const s = new Date(`${d.sd}T${d.st || "09:00"}`);
  let en = new Date(`${d.ed}T${d.et || d.st || "10:00"}`);
  if (en < s) en = new Date(+s + 3600e3);
  return { ...base, start_at: s.toISOString(), end_at: en.toISOString(), start_date: null, end_date: null };
}

async function save() {
  if (!draft || draft.recurring) return;
  const row = rowFromDraft();
  const wasNew = !draft.id;
  if (wasNew) {
    const r = await insert("events", { ...row, calendar_id: draft.calendar_id || null, uid: `${crypto.randomUUID()}@getcoal.com`, instance: "", href: null, etag: null, recurring: false, dirty: !PREVIEW, deleted: false });
    if (!r) return;
    if (!daysOfView().includes(evDay(r))) ui.cursor = evDay(r);
  } else {
    await update("events", draft.id, { ...row, ...(draft.href ? {} : { calendar_id: draft.calendar_id || null }), dirty: !PREVIEW });
  }
  closeEditor();
  syncCalendar();
  toast(wasNew ? "Termin angelegt" : "Termin gesichert");
}

async function del() {
  const e = db.events.find((x) => x.id === draft.id);
  closeEditor();
  if (!e) return;
  const links = db.todoEventLinks.filter((l) => l.event_uid === e.uid && l.event_instance === e.instance);
  for (const l of links) await remove("todoEventLinks", l.id);
  if (e.href && !PREVIEW) {
    await update("events", e.id, { deleted: true, dirty: true });
    syncCalendar(300);
    toast("Termin gelöscht – auch in Apple");
  } else {
    const row = await remove("events", e.id);
    if (row) toast("Termin gelöscht", { label: "Rückgängig", run: async () => { await restore("events", row); for (const l of links) await restore("todoEventLinks", l); } });
  }
}

async function link(todoId) {
  const e = db.events.find((x) => x.id === draft.id);
  if (!e) return;
  if (!db.todoEventLinks.some((l) => l.todo_id === todoId && l.event_uid === e.uid && l.event_instance === e.instance))
    await insert("todoEventLinks", { todo_id: todoId, event_uid: e.uid, event_instance: e.instance });
  const t = db.todos.find((x) => x.id === todoId);
  if (t && t.mode !== "termin") await update("todos", todoId, { mode: "termin", day: null, day_time: null });
}
async function addTodo() {
  const input = $('#cal-editor [data-f="newtodo"]');
  const title = input?.value.trim();
  if (!title) return;
  const t = await insert("todos", { title, type_id: null, project_id: null, mode: "termin", day: null, day_time: null, deadline_date: null, deadline_time: null, priority: 0, recurrence: null, note: null, done_at: null, sort: 0 });
  if (t) await link(t.id);
  renderEditor();
  $('#cal-editor [data-f="newtodo"]')?.focus();
}

/* ---------- Ereignisse ---------- */
export async function onClick(b, saveSettings) {
  const act = b.dataset.act;
  const days = daysOfView();
  if (act === "cal-view") { ui.view = b.dataset.v; ui.scrollTop = null; return "render"; }
  if (act === "cal-today") { ui.cursor = today(); ui.scrollTop = null; return "render"; }
  if (act === "cal-prev" || act === "cal-next") {
    const s = act === "cal-prev" ? -1 : 1;
    if (ui.view === "monat") ui.cursor = addMonths(ui.cursor, s);
    else if (ui.view === "liste") ui.cursor = addDays(ui.cursor, 21 * s);
    else ui.cursor = addDays(ui.view === "woche" && !narrow() ? weekStart(ui.cursor) : ui.cursor, s * days.length);
    return "render";
  }
  if (act === "cal-goto") { ui.cursor = b.dataset.d; ui.view = "tag"; ui.scrollTop = null; return "render"; }
  if (act === "cal-todos" || act === "cal-todos-set") { state.settings.calTodos = !showTodos(); saveSettings(); return "render"; }
  if (act === "cal-new") { openEditor(newDraft(ui.view === "monat" || ui.view === "liste" ? null : days.includes(today()) ? today() : days[0])); return; }
  if (act === "cal-open") { const e = db.events.find((x) => x.id === b.dataset.id); if (e) openEditor(draftFrom(e)); return; }
  if (act === "cal-sync") { if (notConfigured()) { location.hash = "#/einstellungen"; return; } syncCalendar(0); return "render"; }
  if (act === "cal-vis") { const c = db.calendars.find((x) => x.id === b.dataset.id); if (c) await update("calendars", c.id, { visible: c.visible === false }); return "render"; }
}

/** Nach dem Zeichnen: Raster scrollen, Klick in freie Fläche legt einen Termin an, beim ersten Öffnen abgleichen. */
export function mount() {
  const sc = $("#cg-scroll");
  if (sc) {
    if (ui.scrollTop == null) {
      const days = daysOfView(), now = new Date();
      ui.scrollTop = days.includes(today()) ? Math.max(0, (now.getHours() - 2) * H) : 7 * H;
    }
    sc.scrollTop = ui.scrollTop;
    sc.addEventListener("scroll", () => (ui.scrollTop = sc.scrollTop), { passive: true });
    sc.addEventListener("click", (e) => {
      const col = e.target.closest(".cg-col");
      if (!col || e.target !== col) return;
      const y = e.clientY - col.getBoundingClientRect().top;
      openEditor(newDraft(col.dataset.d, Math.max(0, Math.min(1410, (y / H) * 60))));
    });
  }
  if (!ui.synced && !PREVIEW && !notConfigured()) { ui.synced = true; syncCalendar(300); }
}
export const isGrid = () => ui.view === "tag" || ui.view === "woche";
export { termDay };

/* Kennzahl für das Dashboard: Termine heute und der nächste Beginn */
export function dashCount() {
  if (!db.loaded) return null;
  const evs = eventsOn(today());
  const now = new Date();
  const next = evs.filter((e) => !e.all_day && evStart(e) > now).sort((a, b) => evStart(a) - evStart(b))[0];
  return { count: evs.length, next: next ? timeLabel(next, today()).split("–")[0] : null };
}
