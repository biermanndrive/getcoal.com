// Startseite als Dashboard: Kennzahlen, ein Haupt-Diagramm und das Glut-Raster.
import { icon } from "./icons.js";
import { esc, today, parseYmd, MONS } from "./core.js";
import * as habits from "./habits.js";
import * as todos from "./todos.js";
import * as calendar from "./calendar.js";
import * as projects from "./projects.js";

const pct = (v) => (v == null ? "–" : Math.round(v * 100));
const dLabel = (d) => { const x = parseYmd(d); return `${x.getDate()}. ${MONS[x.getMonth()]}`; };

/** Veränderung gegenüber dem Vorzeitraum, mit Bezug im Text. */
function delta(now, before, unit, ref = "vs. 30 Tage davor") {
  if (now == null || before == null) return `<span class="kpi-sub">${ref}: keine Daten</span>`;
  const d = now - before, up = d >= 0.005 * (unit === "%" ? 1 : 100);
  const txt = unit === "%" ? `${d >= 0 ? "+" : "−"}${Math.abs(Math.round(d * 100))} Pkt.` : `${d >= 0 ? "+" : "−"}${Math.abs(Math.round(d))}`;
  const flat = Math.abs(unit === "%" ? d * 100 : d) < 0.5;
  return `<span class="kpi-sub"><b class="${flat ? "" : up ? "up" : "down"}">${flat ? "±0" : txt}</b> ${ref}</span>`;
}

function kpi(cls, ico, label, big, unit, sub, href) {
  return `<a class="kpi ${cls}" href="${href}"><span class="kpi-top"><span class="kpi-ico">${icon(ico)}</span><span class="label">${esc(label)}</span></span>
    <span class="kpi-num"><b>${big}</b>${unit ? `<span>${unit}</span>` : ""}</span>${sub}</a>`;
}

/** Weiche Kurve durch die Punkte (Catmull-Rom → Bézier). */
function smooth(pts) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

function trendChart(h) {
  const W = 760, H = 240, L = 40, R = 12, T = 12, B = 28, n = h.cur.length;
  const x = (i) => L + (i / (n - 1)) * (W - L - R), y = (v) => T + (1 - v) * (H - T - B);
  const avg7 = (s) => s.map((_, i) => { const v = s.slice(Math.max(0, i - 6), i + 1).map((q) => q.p).filter((q) => q != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; });
  const line = (s) => smooth(avg7(s).map((v, i) => [x(i), y(v)]));
  const cur = line(h.cur), lx = x(n - 1), ly = y(avg7(h.cur)[n - 1]);
  const grid = [0, .5, 1].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="g"/><text x="${L - 8}" y="${y(v) + 4}" class="yl">${v * 100}</text>`).join("");
  const xl = [0, Math.floor((n - 1) / 2), n - 1].map((i, k) => `<text x="${x(i)}" y="${H - 6}" class="xl" text-anchor="${k === 0 ? "start" : k === 2 ? "end" : "middle"}">${dLabel(h.cur[i].d)}</text>`).join("");
  return `<svg class="trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="Habit-Erfüllung der letzten 30 Tage: Durchschnitt ${pct(h.avg)} Prozent">
    <defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--orange)" stop-opacity=".38"/><stop offset="1" stop-color="var(--orange)" stop-opacity="0"/></linearGradient></defs>
    ${grid}${xl}
    <path d="${line(h.prev)}" class="prev"/>
    <path d="${cur} L${lx} ${y(0)} L${L} ${y(0)} Z" fill="url(#area)"/>
    <path d="${cur}" class="now"/>
    <circle cx="${lx}" cy="${ly}" r="9" class="halo"/><circle cx="${lx}" cy="${ly}" r="4.5" class="pt"/>
  </svg>`;
}

function heatGrid(h) {
  const wds = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  const lvl = (p) => (p === undefined ? "fut" : p == null ? "none" : p === 0 ? "l0" : p < .34 ? "l1" : p < .67 ? "l2" : p < 1 ? "l3" : "l4");
  const cells = h.heat.map((c) => `<i class="hc ${lvl(c.p)}" title="${dLabel(c.d)}${c.p != null && c.p !== undefined ? ` · ${Math.round(c.p * 100)} %` : ""}"></i>`).join("");
  return `<div class="heat-wrap"><div class="heat-days" aria-hidden="true">${wds.map((w) => `<span>${w}</span>`).join("")}</div><div class="heat" role="img" aria-label="Erfüllung der Habits je Tag, letzte 12 Wochen">${cells}</div></div>
    <div class="heat-legend"><span>weniger</span><i class="hc l0"></i><i class="hc l1"></i><i class="hc l2"></i><i class="hc l3"></i><i class="hc l4"></i><span>mehr</span></div>`;
}

export function view(panel) {
  const hd = habits.dashData(), ts = habits.todayStat(), td = todos.dashCount(), cal = calendar.dashCount(), pr = projects.dashCount();
  const loading = !hd;
  const habitsKpi = kpi("hot", "habits", "Habits heute", ts ? ts.done : "–", ts ? `von ${ts.total}` : "", ts ? `<span class="kpi-bar" aria-hidden="true"><i style="width:${Math.round((ts.done / ts.total) * 100)}%"></i></span>` : `<span class="kpi-sub">Noch keine Habits</span>`, "#/habits/heute");
  const kpis = [
    habitsKpi,
    kpi("", "todos", "Heute fällig", td ? td.due : "–", "", `<span class="kpi-sub">${td ? (td.overdue ? `<b class="down">${td.overdue} überfällig</b>` : "nichts überfällig") : ""}</span>`, "#/todos"),
    kpi("", "calendar", "Termine heute", cal ? cal.count : "–", "", `<span class="kpi-sub">${cal ? (cal.next ? `nächster um ${esc(cal.next)}` : cal.count ? "keiner mehr offen" : "frei") : ""}</span>`, "#/kalender"),
    kpi("", "projects", "Aktive Projekte", pr ? pr.active : "–", "", `<span class="kpi-sub">${pr ? `von ${pr.total} insgesamt` : ""}</span>`, "#/projekte"),
    kpi("", "fitness", "Schlaf Ø", hd?.sleep != null ? Math.round(hd.sleep) : "–", hd?.sleep != null ? "von 100" : "", loading ? "" : delta(hd.sleep, hd.prevSleep, "n"), "#/habits/statistik"),
  ].join("");
  const trend = loading ? `<p class="empty">Lädt …</p>` : `
    <div class="card-head"><div><h2>Habit-Erfüllung</h2><p class="card-sub">7-Tage-Schnitt, letzte 30 Tage</p></div>
      <div class="card-fig"><b>${pct(hd.avg)}${hd.avg != null ? `<small>%</small>` : ""}</b>${delta(hd.avg, hd.prevAvg, "%")}</div></div>
    ${trendChart(hd)}
    <p class="legend"><i class="lg now"></i>Diese 30 Tage <i class="lg prev"></i>30 Tage davor</p>`;
  const heat = loading ? `<p class="empty">Lädt …</p>` : `<div class="card-head"><div><h2>Glut-Raster</h2><p class="card-sub">Erfüllung je Tag, 12 Wochen</p></div></div>${heatGrid(hd)}`;
  return `<section class="kpis" aria-label="Kennzahlen">${kpis}</section>
    <div class="dgrid">
      <section class="card c-trend">${trend}</section>
      <section class="card c-cal">${panel("kalender", "Termine heute", calendar.homePanel())}</section>
      <section class="card c-heat">${heat}</section>
      <section class="card c-due">${panel("todos", "Heute fällig", todos.homePanel())}</section>
      <section class="card c-habits">${panel("habits", "Habits heute", habits.homePanel())}</section>
      <section class="card c-proj">${panel("projekte", "Aktive Projekte", projects.homePanel())}</section>
    </div>`;
}
