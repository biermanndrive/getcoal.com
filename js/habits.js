// Habit Tracker: Monatsseite (wie ein quer liegendes DIN-A4-Blatt), Heute zum Eintragen, Statistik.
// Tabellen: habits (Start-/Endmonat), habit_months (Highlight, 3 Ziele), habit_days (Highlight, Schlafscore, Stern), habit_checks (Haken).
import { icon } from "./icons.js";
import { db, insert, update, remove, ensureTodosForMonth } from "./data.js";
import { $, esc, state, today, addDays, parseYmd, ymd, WD, WDS, MON, MONS, toast, PREVIEW } from "./core.js";
import { eventsOfTodo, evDay } from "./cal-util.js";

const MAX_HABITS = 12, MAX_STARS = 5, SLEEP_MIN = 50, SLEEP_MAX = 100;
const ui = { month: null, day: null, manage: false, lastSub: null };

/* ---------- Monate und Tage ---------- */
const pad = (n) => String(n).padStart(2, "0");
export const monthOf = (d) => d.slice(0, 8) + "01";
const monthAdd = (m, n) => { const [y, mo] = m.split("-").map(Number); const x = new Date(y, mo - 1 + n, 1); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-01`; };
const daysOfMonth = (m) => { const out = []; for (let d = m; monthOf(d) === m; d = addDays(d, 1)) out.push(d); return out; };
const monthName = (m) => MON[Number(m.slice(5, 7)) - 1];
const monthShort = (m) => MONS[Number(m.slice(5, 7)) - 1];
const lastDay = (m) => addDays(monthAdd(m, 1), -1);

export const activeHabits = (m) => db.habits.filter((h) => h.start_month <= m && (!h.end_month || h.end_month >= m)).sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
const dayRow = (d) => db.habitDays.find((x) => x.day === d) || null;
const monthRow = (m) => db.habitMonths.find((x) => x.month === m) || null;
let checkIdx = null, checkLen = -1, checkRef = null;
function checks() {
  if (checkRef !== db.habitChecks || checkLen !== db.habitChecks.length || !checkIdx) {
    checkIdx = new Map(db.habitChecks.map((c) => [c.habit_id + "|" + c.day, c])); checkRef = db.habitChecks; checkLen = db.habitChecks.length;
  }
  return checkIdx;
}
const isChecked = (hid, d) => checks().has(hid + "|" + d);
const starsIn = (m) => db.habitDays.filter((x) => x.star && monthOf(x.day) === m).length;

/* ---------- To-do-Kennzahl: erledigte ÷ fällige To-dos des Tages ---------- */
export function todoScore(d) {
  const due = db.todos.filter((t) => (t.mode === "tag" && t.day === d) || t.deadline_date === d || (t.mode === "termin" && eventsOfTodo(t).some((e) => evDay(e) === d)));
  if (!due.length) return { due: 0, done: 0, level: null, pct: null, list: [] };
  const done = due.filter((t) => t.done_at).length, pct = done / due.length;
  const level = pct < .2 ? 1 : pct < .4 ? 2 : pct < .6 ? 3 : pct < .8 ? 4 : 5;
  return { due: due.length, done, pct, level, list: due };
}
function scoreIcon(s, size = 18) {
  if (!s.level) return `<span class="hb-dash" title="Keine fälligen To-dos">–</span>`;
  const f = [0, 0, .25, .5, .75, 1][s.level], r = size / 2 - 1.5, c = size / 2;
  let fill = "";
  if (f === 1) fill = `<circle cx="${c}" cy="${c}" r="${r}" fill="var(--accent)"/>`;
  else if (f > 0) {
    const a = f * 2 * Math.PI, x = c + r * Math.sin(a), y = c - r * Math.cos(a);
    fill = `<path d="M${c} ${c} L${c} ${c - r} A${r} ${r} 0 ${f > .5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z" fill="var(--accent)"/>`;
  }
  return `<svg class="hb-score" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${s.done} von ${s.due} To-dos erledigt (${Math.round(s.pct * 100)} %)"><title>${s.done} von ${s.due} erledigt · ${Math.round(s.pct * 100)} %</title><circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="var(--accent)" stroke-width="1.5" opacity=".7"/>${fill}</svg>`;
}

/* ---------- Schreiben ---------- */
async function toggleCheck(hid, d) {
  const c = checks().get(hid + "|" + d);
  if (c) await remove("habitChecks", c.id); else await insert("habitChecks", { habit_id: hid, day: d });
}
async function setDay(d, patch) {
  const r = dayRow(d);
  if (r) { if (Object.keys(patch).some((k) => r[k] !== patch[k])) await update("habitDays", r.id, patch); }
  else await insert("habitDays", { day: d, highlight: null, sleep_score: null, star: false, ...patch });
}
async function setMonth(m, patch) {
  const r = monthRow(m);
  if (r) await update("habitMonths", r.id, patch);
  else await insert("habitMonths", { month: m, highlight: null, goals: [], ...patch });
}
async function toggleStar(d) {
  if (d > today()) return;
  const on = !!dayRow(d)?.star;
  if (!on && starsIn(monthOf(d)) >= MAX_STARS) { toast(`Schon ${MAX_STARS} Sterntage in diesem Monat – erst einen anderen Stern entfernen.`); return; }
  await setDay(d, { star: !on });
}
const goalsOf = (m) => { const g = monthRow(m)?.goals || []; return [0, 1, 2].map((i) => ({ text: g[i]?.text || "", done: g[i]?.done ?? null })); };

/* ---------- Ansicht ---------- */
export function view(sub) {
  if (!ui.month) ui.month = monthOf(today());
  if (!ui.day) ui.day = today();
  const tab = sub === "heute" || sub === "statistik" ? sub : "monat";
  if (sub !== ui.lastSub && tab === "heute" && ui.lastSub !== "heute") ui.day = ui.day > today() ? today() : ui.day;
  ui.lastSub = sub;
  if (!db.loaded) return `<p class="tempty">Lädt …</p>`;
  const body = tab === "heute" ? dayView() : tab === "statistik" ? statsView() : monthView();
  const tb = (k, href, ic, label) => `<a href="${href}" class="${tab === k ? "on" : ""}" ${tab === k ? 'aria-current="page"' : ""}>${icon(ic)}<span>${label}</span></a>`;
  return `<div class="hb hb-${tab}">${body}</div>
    <nav class="hb-bar glass" aria-label="Habit Tracker">${tb("monat", "#/habits", "grid", "Home")}${tb("heute", "#/habits/heute", "today", "Heute")}${tb("statistik", "#/habits/statistik", "chart", "Statistik")}</nav>
    ${ui.manage && tab === "monat" ? manageSheet() : ""}`;
}

/* ----- Monatsseite ----- */
function miniCal(m) {
  const first = parseYmd(m), lead = (first.getDay() + 6) % 7, td = today();
  const cells = Array(lead).fill(`<span></span>`).concat(daysOfMonth(m).map((d) => {
    const star = dayRow(d)?.star;
    return `<button type="button" class="${d === td ? "now" : ""} ${star ? "star" : ""}" data-act="hb-goday" data-d="${d}" aria-label="${Number(d.slice(8))}. ${monthName(m)}${star ? ", Sterntag" : ""}">${Number(d.slice(8))}</button>`;
  }));
  return `<div class="hb-mini" aria-label="Mini-Kalender">${["M", "D", "M", "D", "F", "S", "S"].map((x) => `<span class="label">${x}</span>`).join("")}${cells.join("")}</div>`;
}

function monthView() {
  const m = ui.month, days = daysOfMonth(m), hs = activeHabits(m), td = today(), mr = monthRow(m);
  ensureTodosForMonth(m);
  const goals = goalsOf(m);
  const canRate = lastDay(m) <= addDays(td, 2);
  const stars = starsIn(m);
  const head = `<header class="hb-head">
    <div class="hb-title">
      <div class="hb-mnav">
        <h1><span>${monthName(m)}</span><small class="label">${m.slice(0, 4)}</small></h1>
        <span class="hb-arrows">
          <button type="button" class="icon-btn" data-act="hb-month" data-n="-1" aria-label="Voriger Monat">${icon("left")}</button>
          ${m !== monthOf(today()) ? `<button type="button" class="btn sm" data-act="hb-month-now">Heute</button>` : ""}
          <button type="button" class="icon-btn" data-act="hb-month" data-n="1" aria-label="Nächster Monat">${icon("right")}</button>
        </span>
      </div>
      <label class="hb-mhl"><span class="label">Monats-Highlight</span><input data-hf="mhl" data-id="${m}" value="${esc(mr?.highlight || "")}" maxlength="300" placeholder="Was war das Beste in diesem Monat?"></label>
      <div class="hb-actions">
        <a class="btn pri" href="#/habits/heute" data-act="hb-today">${icon("edit")}Eintragen</a>
        <button type="button" class="btn" data-act="hb-manage">${icon("habits")}Habits</button>
        <span class="hb-stars" title="Sterntage in diesem Monat">${icon("star")}${stars}/${MAX_STARS}</span>
      </div>
    </div>
    ${miniCal(m)}
    <div class="hb-goals">
      <span class="label">Monatsziele</span>
      ${goals.map((g, i) => `<div class="hb-goal ${g.done === true ? "yes" : g.done === false ? "no" : ""}">
        <span class="hb-gn">${i + 1}</span>
        <input data-hf="goal" data-i="${i}" data-id="${m}-${i}" value="${esc(g.text)}" maxlength="120" placeholder="Ziel ${i + 1}">
        ${canRate && g.text ? `<div class="hb-rate" role="group" aria-label="Ziel ${i + 1} bewerten">
          <button type="button" data-act="hb-rate" data-i="${i}" data-v="1" aria-pressed="${g.done === true}" title="Erreicht">${icon("check")}</button>
          <button type="button" data-act="hb-rate" data-i="${i}" data-v="0" aria-pressed="${g.done === false}" title="Nicht erreicht">${icon("x")}</button></div>` : ""}
      </div>`).join("")}
      ${!canRate ? `<p class="hint sm">Bewerten kannst du die Ziele am Monatsende.</p>` : ""}
    </div>
  </header>`;

  const RH = 34;
  const sleepVals = days.map((d) => dayRow(d)?.sleep_score ?? null);
  const W = 112, x = (v) => 6 + ((Math.max(SLEEP_MIN, Math.min(SLEEP_MAX, v)) - SLEEP_MIN) / (SLEEP_MAX - SLEEP_MIN)) * (W - 12);
  let path = "", dots = "";
  sleepVals.forEach((v, i) => {
    if (v == null) return;
    const y = i * RH + RH / 2;
    path += `${path && sleepVals[i - 1] != null ? "L" : "M"}${x(v).toFixed(1)} ${y}`;
    dots += `<circle cx="${x(v).toFixed(1)}" cy="${y}" r="3.5"><title>${Number(days[i].slice(8))}. ${monthShort(m)}: Schlafscore ${v}</title></circle>`;
  });
  const grid = [60, 70, 80, 90].map((v) => `<line x1="${x(v)}" x2="${x(v)}" y1="0" y2="${days.length * RH}"/>`).join("");
  const sleepSvg = `<svg class="hb-sleepsvg" width="${W}" height="${days.length * RH}" viewBox="0 0 ${W} ${days.length * RH}" role="img" aria-label="Schlafscore je Tag">
    <g class="g">${grid}</g><path d="${path}"/><g class="d">${dots}</g></svg>`;

  const rows = days.map((d, i) => {
    const x2 = parseYmd(d), dr = dayRow(d), fut = d > td, we = x2.getDay() === 0 || x2.getDay() === 6;
    const s = todoScore(d);
    return `<tr class="hb-row ${d === td ? "now" : ""} ${fut ? "fut" : ""} ${we ? "we" : ""}" data-d="${d}">
      <th scope="row" class="hb-date"><button type="button" data-act="hb-goday" data-d="${d}"><span class="label">${WDS[x2.getDay()]}</span><b>${x2.getDate()}</b></button></th>
      <td class="hb-hl"><input data-hf="hl" data-id="${d}" value="${esc(dr?.highlight || "")}" maxlength="400" placeholder="${d === td ? "Was war heute besonders?" : ""}" aria-label="Highlight ${x2.getDate()}. ${monthName(m)}"></td>
      <td class="hb-st"><button type="button" class="hb-star ${dr?.star ? "on" : ""}" data-act="hb-star" data-d="${d}" ${fut ? "disabled" : ""} aria-pressed="${!!dr?.star}" aria-label="Sterntag ${x2.getDate()}.">${icon("star")}</button></td>
      <td class="hb-td">${fut && !s.level ? "" : scoreIcon(s)}</td>
      ${hs.map((h) => { const on = isChecked(h.id, d); return `<td class="hb-c"><button type="button" class="hb-chk ${on ? "on" : ""}" data-act="hb-check" data-h="${h.id}" data-d="${d}" ${fut ? "disabled" : ""} aria-pressed="${on}" aria-label="${esc(h.name)}, ${x2.getDate()}.">${on ? icon("check") : ""}</button></td>`; }).join("")}
      ${hs.length < 1 ? `<td class="hb-c empty"></td>` : ""}
      ${i === 0 ? `<td class="hb-sleep" rowspan="${days.length}">${sleepSvg}</td>` : ""}
    </tr>`;
  }).join("");
  const habitHeads = hs.length ? hs.map((h) => `<th scope="col" class="hb-hh"><span title="${esc(h.name)}">${esc(h.name)}</span></th>`).join("")
    : `<th scope="col" class="hb-hh empty"><button type="button" class="btn sm" data-act="hb-manage">${icon("plus")}Habits anlegen</button></th>`;
  return `${head}
    <section class="hb-sheet glass" style="--rh:${RH}px">
      <div class="hb-scroll">
        <table class="hb-table">
          <thead><tr>
            <th scope="col" class="hb-date"><span class="label">Tag</span></th>
            <th scope="col" class="hb-hl"><span class="label">Highlight</span></th>
            <th scope="col" class="hb-st" aria-label="Stern">${icon("star")}</th>
            <th scope="col" class="hb-td"><span class="label" title="Anteil erledigter To-dos des Tages">To-dos</span></th>
            ${habitHeads}
            <th scope="col" class="hb-sleep"><span class="label">Schlaf</span><span class="hb-scale"><i>50</i><i>75</i><i>100</i></span></th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
    <p class="hint sm hb-tip">Tag gedrückt halten (am PC Rechtsklick) setzt den Stern. Bis zu ${MAX_STARS} Sterntage pro Monat.</p>`;
}

/* ----- Habits verwalten ----- */
function manageSheet() {
  const m = ui.month, hs = activeHabits(m), full = hs.length >= MAX_HABITS;
  const past = db.habits.filter((h) => h.end_month && h.end_month < m).sort((a, b) => b.end_month.localeCompare(a.end_month));
  return `<div class="sheet-bg editor-bg" id="hb-manage"><div class="editor glass" role="dialog" aria-label="Habits für ${monthName(m)}">
    <div class="ed-head"><h2>Habits ab ${monthName(m)} ${m.slice(0, 4)}</h2><button type="button" class="icon-btn" data-act="hb-manage-close" aria-label="Schließen">${icon("x")}</button></div>
    <p class="hint">Bis zu ${MAX_HABITS} Habits. Entfernen gilt ab diesem Monat; frühere Haken bleiben in der Statistik.</p>
    <ul class="hb-mlist">${hs.map((h, i) => `<li>
      <input data-hf="hname" data-id="${h.id}" value="${esc(h.name)}" maxlength="60" aria-label="Name">
      <button type="button" class="icon-btn" data-act="hb-move" data-id="${h.id}" data-n="-1" ${i === 0 ? "disabled" : ""} aria-label="Nach oben">${icon("up")}</button>
      <button type="button" class="icon-btn" data-act="hb-move" data-id="${h.id}" data-n="1" ${i === hs.length - 1 ? "disabled" : ""} aria-label="Nach unten">${icon("down")}</button>
      <button type="button" class="icon-btn" data-act="hb-end" data-id="${h.id}" aria-label="${esc(h.name)} ab diesem Monat entfernen">${icon("trash")}</button>
    </li>`).join("") || `<li class="hint">Noch keine Habits in diesem Monat.</li>`}</ul>
    <form class="tadd" data-form="hb-add" onsubmit="return false">${icon("plus")}<input name="name" maxlength="60" placeholder="${full ? `Maximal ${MAX_HABITS} Habits` : "Neues Habit, z. B. Morgenroutine"}" ${full ? "disabled" : ""} aria-label="Neues Habit"></form>
    ${past.length ? `<details class="hb-past"><summary class="label">Frühere Habits (${past.length})</summary><ul>${past.map((h) => `<li>${esc(h.name)} <small>${monthShort(h.start_month)} ${h.start_month.slice(2, 4)} – ${monthShort(h.end_month)} ${h.end_month.slice(2, 4)}</small></li>`).join("")}</ul></details>` : ""}
    <div class="ed-foot"><span class="sp"></span><button type="button" class="btn pri" data-act="hb-manage-close">Fertig</button></div>
  </div></div>`;
}

/* ----- Heute (Tagesansicht zum Eintragen) ----- */
function dayView() {
  const d = ui.day, x = parseYmd(d), dr = dayRow(d), m = monthOf(d), hs = activeHabits(m), td = today(), s = todoScore(d);
  ensureTodosForMonth(m);
  const done = hs.filter((h) => isChecked(h.id, d)).length;
  const sleep = dr?.sleep_score;
  return `
    <header class="hb-dhead">
      <button type="button" class="icon-btn" data-act="hb-day" data-n="-1" aria-label="Vortag">${icon("left")}</button>
      <div><p class="label">${d === td ? "Heute" : d === addDays(td, -1) ? "Gestern" : WD[x.getDay()]}</p><h1>${WDS[x.getDay()]}, ${x.getDate()}. ${MON[x.getMonth()]}</h1></div>
      <button type="button" class="icon-btn" data-act="hb-day" data-n="1" ${d >= td ? "disabled" : ""} aria-label="Folgetag">${icon("right")}</button>
      <button type="button" class="hb-star big ${dr?.star ? "on" : ""}" data-act="hb-star" data-d="${d}" aria-pressed="${!!dr?.star}" aria-label="Sterntag">${icon("star")}</button>
    </header>
    ${d !== td ? `<p class="hb-back"><button type="button" class="btn sm" data-act="hb-day-today">Zu heute</button></p>` : ""}
    <section class="glass hb-card">
      <h2><span class="label">Tageshighlight</span></h2>
      <textarea data-hf="hl" data-id="${d}" rows="2" maxlength="400" placeholder="Ein bis zwei Sätze: Was war heute besonders?">${esc(dr?.highlight || "")}</textarea>
    </section>
    <section class="glass hb-card">
      <h2><span class="label">Habits</span><span class="hb-count">${done}/${hs.length}</span></h2>
      ${hs.length ? `<div class="hb-big">${hs.map((h) => { const on = isChecked(h.id, d); return `<button type="button" class="hb-bigchk ${on ? "on" : ""}" data-act="hb-check" data-h="${h.id}" data-d="${d}" aria-pressed="${on}"><span class="bx">${on ? icon("check") : ""}</span>${esc(h.name)}</button>`; }).join("")}</div>`
        : `<p class="empty">Für ${monthName(m)} sind noch keine Habits angelegt. <a href="#/habits" data-act="hb-manage-open">Habits anlegen</a></p>`}
    </section>
    <div class="hb-two">
      <section class="glass hb-card">
        <h2><span class="label">Schlafscore</span><b class="hb-sv">${sleep ?? "–"}</b></h2>
        <input type="range" min="0" max="100" step="1" value="${sleep ?? 75}" data-hf="sleep" data-id="${d}" class="${sleep == null ? "unset" : ""}" aria-label="Schlafscore">
        <div class="hb-sleeprow"><input type="number" min="0" max="100" inputmode="numeric" data-hf="sleepn" data-id="${d}" value="${sleep ?? ""}" placeholder="0–100" aria-label="Schlafscore als Zahl">
          ${sleep != null ? `<button type="button" class="btn sm" data-act="hb-sleep-clear">Leeren</button>` : ""}</div>
      </section>
      <section class="glass hb-card">
        <h2><span class="label">To-dos des Tages</span>${scoreIcon(s, 22)}</h2>
        ${s.due ? `<p class="hb-tdtxt">${s.done} von ${s.due} erledigt · ${Math.round(s.pct * 100)} %</p><ul class="hb-tdlist">${s.list.map((t) => `<li class="${t.done_at ? "done" : ""}">
            <button type="button" class="ctd-chk" data-act="todo-toggle" data-id="${t.id}" role="checkbox" aria-checked="${!!t.done_at}" aria-label="${esc(t.title)} ${t.done_at ? "wieder öffnen" : "erledigen"}">${icon(t.done_at ? "circleCheck" : "circle")}</button>
            <button type="button" class="hb-tdt" data-act="todo-open" data-id="${t.id}">${esc(t.title)}</button></li>`).join("")}</ul>`
          : `<p class="empty">Keine fälligen To-dos – zählt nicht in die Kennzahl.</p>`}
      </section>
    </div>`;
}

/* ----- Statistik ----- */
function monthStats(m) {
  const td = today(), days = daysOfMonth(m).filter((d) => d <= td), hs = activeHabits(m);
  const possible = hs.length * days.length;
  let got = 0;
  for (const h of hs) for (const d of days) if (isChecked(h.id, d)) got++;
  const sl = days.map((d) => dayRow(d)?.sleep_score).filter((v) => v != null);
  const sc = days.map(todoScore).filter((s) => s.level);
  const goals = goalsOf(m).filter((g) => g.text);
  return { m, habitPct: possible ? got / possible : null, sleep: sl.length ? sl.reduce((a, b) => a + b, 0) / sl.length : null,
    todo: sc.length ? sc.reduce((a, s) => a + s.pct, 0) / sc.length : null, goalsSet: goals.length, goalsHit: goals.filter((g) => g.done === true).length, rated: goals.some((g) => g.done != null) };
}
function habitMonthPct(h, m) {
  const td = today(), days = daysOfMonth(m).filter((d) => d <= td);
  if (!days.length || h.start_month > m || (h.end_month && h.end_month < m)) return null;
  return days.filter((d) => isChecked(h.id, d)).length / days.length;
}
/** Etabliert: zwei abgeschlossene Monate am Stück an mindestens 90 % der Tage erfüllt. */
function established(h) {
  const cur = monthOf(today());
  for (let m = h.start_month; m < cur; m = monthAdd(m, 1)) {
    const n = monthAdd(m, 1);
    if (n >= cur) break;
    const a = habitMonthPct(h, m), b = habitMonthPct(h, n);
    if (a != null && b != null && a >= .9 && b >= .9) return true;
  }
  return false;
}

/** Säulen für eine Reihe Monatswerte (eine Reihe, Akzentfarbe, Werte als Tooltip). */
function barChart(months, vals, { max = 1, fmt = (v) => Math.round(v * 100) + " %", label }) {
  const W = 420, H = 170, pl = 46, pb = 26, pt = 10, bw = Math.min(30, (W - pl) / months.length - 10);
  const y = (v) => pt + (H - pt - pb) * (1 - v / max);
  const ticks = [0, max / 2, max];
  const bars = months.map((m, i) => {
    const cx = pl + ((W - pl) / months.length) * (i + .5), v = vals[i];
    const bar = v == null ? "" : (() => { const top = y(v), h = Math.max(2, H - pb - top); return `<path d="M${cx - bw / 2} ${H - pb} V${top + 4} q0 -4 4 -4 h${bw - 8} q4 0 4 4 V${H - pb} Z" class="bar"/>`; })();
    return `<g class="col">${bar}<rect class="hit" x="${cx - (W - pl) / months.length / 2}" y="${pt}" width="${(W - pl) / months.length}" height="${H - pt}"><title>${monthName(m)} ${m.slice(0, 4)}: ${v == null ? "keine Daten" : fmt(v)}</title></rect>
      <text x="${cx}" y="${H - 6}" class="xl">${monthShort(m).replace(".", "")}</text></g>`;
  }).join("");
  return `<svg class="hb-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
    ${ticks.map((t) => `<line x1="${pl}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="gl"/><text x="${pl - 6}" y="${y(t) + 4}" class="yl">${fmt(t)}</text>`).join("")}
    ${bars}</svg>`;
}
function lineChart(months, vals, { min, max, fmt, label }) {
  const W = 420, H = 170, pl = 46, pb = 26, pt = 10, n = months.length;
  const cx = (i) => pl + ((W - pl) / n) * (i + .5), y = (v) => pt + (H - pt - pb) * (1 - (v - min) / (max - min));
  let d = "";
  vals.forEach((v, i) => { if (v == null) return; d += `${d && vals[i - 1] != null ? "L" : "M"}${cx(i).toFixed(1)} ${y(v).toFixed(1)}`; });
  return `<svg class="hb-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
    ${[min, (min + max) / 2, max].map((t) => `<line x1="${pl}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="gl"/><text x="${pl - 6}" y="${y(t) + 4}" class="yl">${fmt(t)}</text>`).join("")}
    <path d="${d}" class="ln"/>
    ${months.map((m, i) => `<g class="col">${vals[i] != null ? `<circle cx="${cx(i)}" cy="${y(vals[i])}" r="4.5" class="pt"/>` : ""}<rect class="hit" x="${cx(i) - (W - pl) / n / 2}" y="${pt}" width="${(W - pl) / n}" height="${H - pt}"><title>${monthName(m)} ${m.slice(0, 4)}: ${vals[i] == null ? "keine Daten" : fmt(vals[i])}</title></rect>
      <text x="${cx(i)}" y="${H - 6}" class="xl">${monthShort(m).replace(".", "")}</text></g>`).join("")}
  </svg>`;
}
function spark(h, months) {
  const vals = months.map((m) => habitMonthPct(h, m));
  return `<span class="hb-spark" aria-hidden="true">${vals.map((v, i) => `<i style="height:${v == null ? 0 : Math.max(2, v * 28)}px" class="${v == null ? "none" : ""}" title="${monthName(months[i])}: ${v == null ? "–" : Math.round(v * 100) + " %"}"></i>`).join("")}</span>`;
}

function statsView() {
  const cur = monthOf(today());
  const firstHabit = db.habits.map((h) => h.start_month).sort()[0];
  const firstDay = db.habitDays.map((x) => monthOf(x.day)).sort()[0];
  const first = [firstHabit, firstDay].filter(Boolean).sort()[0] || cur;
  const months = [];
  for (let m = cur; months.length < 12 && m >= first; m = monthAdd(m, -1)) months.unshift(m);
  const st = months.map(monthStats);
  const now = st[st.length - 1], prev = st[st.length - 2];
  const delta = (a, b, f) => (a == null || b == null ? "" : `<small class="${a >= b ? "up" : "down"}">${a >= b ? "+" : "−"}${f(Math.abs(a - b))} zum Vormonat</small>`);
  const pctF = (v) => Math.round(v * 100) + " %";
  const tiles = `<div class="hb-tiles">
    <div class="glass"><span class="label">Habits ${monthShort(cur)}</span><b>${now.habitPct == null ? "–" : pctF(now.habitPct)}</b>${delta(now.habitPct, prev?.habitPct, pctF)}</div>
    <div class="glass"><span class="label">Schlafscore Ø</span><b>${now.sleep == null ? "–" : Math.round(now.sleep)}</b>${delta(now.sleep, prev?.sleep, (v) => Math.round(v))}</div>
    <div class="glass"><span class="label">To-dos Ø</span><b>${now.todo == null ? "–" : pctF(now.todo)}</b>${delta(now.todo, prev?.todo, pctF)}</div>
    <div class="glass"><span class="label">Sterntage</span><b>${starsIn(cur)}/${MAX_STARS}</b><small>insgesamt ${db.habitDays.filter((x) => x.star).length}</small></div>
  </div>`;
  const all = db.habits.slice().sort((a, b) => (a.end_month ? 1 : 0) - (b.end_month ? 1 : 0) || a.sort - b.sort);
  const habitRows = all.map((h) => {
    const p = habitMonthPct(h, cur), est = established(h), gone = h.end_month && h.end_month < cur;
    return `<li class="${gone ? "gone" : ""}">
      <span class="hb-hn">${esc(h.name)}${est ? ` <em class="hb-est" title="Zwei Monate am Stück an mindestens 90 % der Tage erfüllt – du könntest es aus der Liste nehmen und Platz für ein neues machen.">etabliert</em>` : ""}${gone ? ` <small>bis ${monthShort(h.end_month)} ${h.end_month.slice(0, 4)}</small>` : ""}</span>
      ${spark(h, months)}
      <span class="hb-hp">${gone ? "–" : p == null ? "–" : pctF(p)}</span>
    </li>`;
  }).join("");
  const best = db.habitDays.filter((x) => x.star).sort((a, b) => b.day.localeCompare(a.day));
  const bestHtml = best.length ? `<ul class="hb-best">${best.slice(0, 30).map((x) => { const d = parseYmd(x.day); return `<li><button type="button" data-act="hb-goday" data-d="${x.day}"><span class="label">${WDS[d.getDay()]} ${d.getDate()}. ${MONS[d.getMonth()]} ${d.getFullYear()}</span><span>${esc(x.highlight || "Ohne Highlight")}</span></button></li>`; }).join("")}</ul>`
    : `<p class="empty">Noch keine Sterntage. Halte auf der Monatsseite einen Tag gedrückt, um ihn zu markieren.</p>`;
  const goalsHtml = `<div class="hb-goalbars">${st.map((s) => `<div title="${monthName(s.m)}: ${s.goalsSet ? `${s.goalsHit} von ${s.goalsSet} erreicht` : "keine Ziele"}">
      <span class="dots">${[0, 1, 2].map((i) => `<i class="${i < s.goalsHit ? "hit" : i < s.goalsSet ? (s.rated ? "miss" : "open") : "none"}"></i>`).join("")}</span><span class="xl">${monthShort(s.m).replace(".", "")}</span></div>`).join("")}</div>`;
  return `
    <header class="mod-head"><span class="ti">${icon("chart")}</span><div><h1>Statistik</h1><p>Die letzten ${months.length} ${months.length === 1 ? "Monat" : "Monate"}</p></div></header>
    ${tiles}
    <div class="hb-charts">
      <section class="glass hb-card"><h2>Habits erfüllt</h2>${barChart(months, st.map((s) => s.habitPct), { label: "Anteil erfüllter Habits je Monat" })}</section>
      <section class="glass hb-card"><h2>Schlafscore Ø</h2>${lineChart(months, st.map((s) => s.sleep), { min: 50, max: 100, fmt: (v) => Math.round(v), label: "Durchschnittlicher Schlafscore je Monat" })}</section>
      <section class="glass hb-card"><h2>To-do-Kennzahl Ø</h2>${barChart(months, st.map((s) => s.todo), { label: "Durchschnittlicher Anteil erledigter To-dos je Monat" })}</section>
      <section class="glass hb-card"><h2>Monatsziele erreicht</h2>${goalsHtml}<p class="hint sm hb-legend"><i class="hit"></i>erreicht <i class="miss"></i>nicht erreicht <i class="open"></i>noch offen</p></section>
    </div>
    <section class="glass hb-card"><h2>Habits über die Monate</h2><ul class="hb-hlist">${habitRows || `<li class="hint">Noch keine Habits.</li>`}</ul></section>
    <section class="glass hb-card"><h2>${icon("star")}Beste Tage</h2>${bestHtml}</section>`;
}

/* ---------- Startseite: Habits von heute ---------- */
export function homePanel() {
  if (!db.loaded) return `<p class="empty">Lädt …</p>`;
  const d = today(), hs = activeHabits(monthOf(d));
  if (!hs.length) return `<p class="empty">Noch keine Habits angelegt.<small><a href="#/habits">Im Habit Tracker anlegen</a></small></p>`;
  const done = hs.filter((h) => isChecked(h.id, d)).length;
  return `<div class="hb-home">${hs.map((h) => { const on = isChecked(h.id, d); return `<button type="button" class="hb-pill ${on ? "on" : ""}" data-act="hb-check" data-h="${h.id}" data-d="${d}" aria-pressed="${on}">${icon(on ? "circleCheck" : "circle")}${esc(h.name)}</button>`; }).join("")}</div>
    <div class="hb-homefoot"><span class="label">${done} von ${hs.length}</span><a class="btn sm" href="#/habits/heute">${icon("edit")}Eintragen</a></div>`;
}

/* ---------- Ereignisse ---------- */
export async function onClick(b) {
  const act = b.dataset.act;
  if (act === "hb-check") { await toggleCheck(b.dataset.h, b.dataset.d); return; }
  if (act === "hb-star") { await toggleStar(b.dataset.d); return; }
  if (act === "hb-month-now") { ui.month = monthOf(today()); return "render"; }
  if (act === "hb-month") { ui.month = monthAdd(ui.month, Number(b.dataset.n)); return "render"; }
  if (act === "hb-goday") { ui.day = b.dataset.d > today() ? today() : b.dataset.d; ui.month = monthOf(ui.day); location.hash = "#/habits/heute"; return; }
  if (act === "hb-today") { ui.day = today(); return; }
  if (act === "hb-day") { const n = addDays(ui.day, Number(b.dataset.n)); if (n <= today()) { ui.day = n; ui.month = monthOf(n); } return "render"; }
  if (act === "hb-day-today") { ui.day = today(); ui.month = monthOf(ui.day); return "render"; }
  if (act === "hb-manage" || act === "hb-manage-open") { ui.manage = true; if (act === "hb-manage-open") { ui.month = monthOf(ui.day); } return "render"; }
  if (act === "hb-manage-close") { ui.manage = false; return "render"; }
  if (act === "hb-rate") {
    const g = goalsOf(ui.month), i = Number(b.dataset.i), v = b.dataset.v === "1";
    g[i].done = g[i].done === v ? null : v;
    await setMonth(ui.month, { goals: g }); return;
  }
  if (act === "hb-sleep-clear") { await setDay(ui.day, { sleep_score: null }); return; }
  if (act === "hb-move") {
    const hs = activeHabits(ui.month), i = hs.findIndex((h) => h.id === b.dataset.id), j = i + Number(b.dataset.n);
    if (j < 0 || j >= hs.length) return;
    [hs[i], hs[j]] = [hs[j], hs[i]];
    for (const [k, h] of hs.entries()) if (h.sort !== k + 1) await update("habits", h.id, { sort: k + 1 });
    return;
  }
  if (act === "hb-end") {
    const h = db.habits.find((x) => x.id === b.dataset.id);
    if (!h) return;
    const hasChecks = db.habitChecks.some((c) => c.habit_id === h.id);
    if (h.start_month >= ui.month) {
      if (hasChecks && !confirm(`„${h.name}“ beginnt in diesem Monat. Entfernen löscht es mitsamt seinen Haken. Fortfahren?`)) return;
      await remove("habits", h.id);
      db.habitChecks = db.habitChecks.filter((c) => c.habit_id !== h.id);
    } else {
      await update("habits", h.id, { end_month: monthAdd(ui.month, -1) });
      toast(`„${h.name}“ ab ${monthName(ui.month)} entfernt – die Geschichte bleibt in der Statistik.`);
    }
    return;
  }
}

/** Texteingaben: kurz nach dem Tippen speichern, sofort beim Verlassen des Felds. */
const timers = new Map();
function saveText(el) {
  const f = el.dataset.hf, id = el.dataset.id, v = el.value;
  if (f === "hl") return setDay(id, { highlight: v.trim() || null });
  if (f === "mhl") return setMonth(id, { highlight: v.trim() || null });
  if (f === "goal") { const g = goalsOf(ui.month); g[Number(el.dataset.i)].text = v.trim(); if (!v.trim()) g[Number(el.dataset.i)].done = null; return setMonth(ui.month, { goals: g }); }
  if (f === "hname") { const n = v.trim(); if (n) return update("habits", id, { name: n.slice(0, 60) }); }
  if (f === "sleep" || f === "sleepn") {
    if (v === "") return setDay(id, { sleep_score: null });
    const n = Math.max(0, Math.min(100, Math.round(Number(v))));
    if (Number.isFinite(n)) return setDay(id, { sleep_score: n });
  }
}
export function onInput(el) {
  if (!el.dataset.hf) return;
  if (el.dataset.hf === "sleep") { const out = $(".hb-sv"); if (out) out.textContent = el.value; el.classList.remove("unset"); }
  clearTimeout(timers.get(el));
  timers.set(el, setTimeout(() => { timers.delete(el); saveText(el); }, el.dataset.hf.startsWith("sleep") ? 250 : 700));
}
export function onChange(el) {
  if (!el.dataset.hf) return;
  clearTimeout(timers.get(el)); timers.delete(el);
  saveText(el);
}
export async function onSubmit(form) {
  if (form.dataset.form !== "hb-add") return false;
  const input = form.elements.name, name = input.value.trim();
  if (!name) return true;
  const hs = activeHabits(ui.month);
  if (hs.length >= MAX_HABITS) { toast(`Maximal ${MAX_HABITS} Habits pro Monat.`); return true; }
  input.value = "";
  await insert("habits", { name: name.slice(0, 60), start_month: ui.month, end_month: null, sort: (hs[hs.length - 1]?.sort || 0) + 1 });
  return true;
}
export const isEditing = () => { const a = document.activeElement; return !!a?.dataset?.hf && ["INPUT", "TEXTAREA"].includes(a.tagName) && a.type !== "range"; };

/** Nach dem Zeichnen: Stern per langem Drücken oder Rechtsklick; Sheet mit Escape schließen. */
export function mount(rerender) {
  // Stern: Tageszeile oder Tag im Mini-Kalender gedrückt halten (iPhone) oder Rechtsklick (PC)
  for (const host of [$(".hb-table tbody"), $(".hb-mini")]) {
    if (!host) continue;
    const dayOf = (e) => (host.classList.contains("hb-mini") ? e.target.closest("button[data-d]") : e.target.closest(".hb-row"))?.dataset.d;
    let t = null, fired = false, sx = 0, sy = 0;
    host.addEventListener("pointerdown", (e) => {
      const d = dayOf(e);
      if (!d || e.target.closest("input") || e.button !== 0) return;
      fired = false; sx = e.clientX; sy = e.clientY;
      t = setTimeout(() => { fired = true; navigator.vibrate?.(12); toggleStar(d); }, 520);
    });
    const cancel = () => clearTimeout(t);
    host.addEventListener("pointermove", (e) => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 8) cancel(); });
    host.addEventListener("pointerup", cancel); host.addEventListener("pointercancel", cancel); host.addEventListener("pointerleave", cancel);
    host.addEventListener("click", (e) => { if (fired) { e.stopPropagation(); e.preventDefault(); fired = false; } }, true);
    host.addEventListener("contextmenu", (e) => {
      const d = dayOf(e);
      if (!d || e.target.closest("input")) return;
      e.preventDefault(); toggleStar(d);
    });
  }
  // Heute: nach links/rechts wischen wechselt den Tag
  const dayEl = $(".hb-heute");
  if (dayEl) {
    let x0 = null, y0 = 0;
    dayEl.addEventListener("touchstart", (e) => { if (e.target.closest("input, textarea")) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    dayEl.addEventListener("touchend", (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * .6) return;
      const n = addDays(ui.day, dx > 0 ? -1 : 1);
      if (n > today()) return;
      ui.day = n; ui.month = monthOf(n); rerender();
    }, { passive: true });
  }
  const sheet = $("#hb-manage");
  if (sheet) {
    sheet.addEventListener("mousedown", (e) => { if (e.target === sheet) { ui.manage = false; rerender(); } });
    sheet.addEventListener("keydown", (e) => { if (e.key === "Escape") { ui.manage = false; rerender(); } });
    if (!sheet.contains(document.activeElement)) sheet.querySelector('[data-form="hb-add"] input:not([disabled])')?.focus({ preventScroll: true });
  }
}

/* Kernzahl für die Startseite: erledigte Habits heute */
export function todayStat() {
  if (!db.loaded) return null;
  const d = today(), hs = activeHabits(monthOf(d));
  if (!hs.length) return null;
  return { done: hs.filter((h) => isChecked(h.id, d)).length, total: hs.length };
}

/* Daten für das Dashboard: Erfüllung der letzten 30 Tage, Vergleich, Schlaf und Glut-Raster (12 Wochen) */
export function dashData() {
  if (!db.loaded) return null;
  const td = today();
  const dayPct = (d) => { const hs = activeHabits(monthOf(d)); return hs.length ? hs.filter((h) => isChecked(h.id, d)).length / hs.length : null; };
  const span = (n, end) => Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));
  const avg = (v) => { const x = v.filter((n) => n != null); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null; };
  const cur = span(30, td), prev = span(30, addDays(td, -30));
  const wd = (parseYmd(td).getDay() + 6) % 7;
  const start = addDays(td, -wd - 77);
  const heat = Array.from({ length: 84 }, (_, i) => { const d = addDays(start, i); return { d, p: d > td ? undefined : dayPct(d) }; });
  return {
    cur: cur.map((d) => ({ d, p: dayPct(d) })), prev: prev.map((d) => ({ d, p: dayPct(d) })),
    avg: avg(cur.map(dayPct)), prevAvg: avg(prev.map(dayPct)),
    sleep: avg(cur.map((d) => dayRow(d)?.sleep_score)), prevSleep: avg(prev.map((d) => dayRow(d)?.sleep_score)),
    heat,
  };
}
