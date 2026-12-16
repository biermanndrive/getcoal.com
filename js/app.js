import { APP_VERSION } from "./config.js";
import { MODULES, moduleByKey, PALETTE, colorHex, DEFAULT_SETTINGS } from "./modules.js";
import { icon } from "./icons.js";
import { logo, wordmark, installLogoSymbol } from "./logo.js";
import { $, esc, LOCAL, PREVIEW, sb, state, WDS, MONS } from "./core.js";
import { loadAll, onData, subscribe, unsubscribe } from "./data.js";
import * as todos from "./todos.js";
import * as projects from "./projects.js";
import * as notes from "./notes.js";
import * as calendar from "./calendar.js";
import * as habits from "./habits.js";
import * as push from "./push.js";

const app = $("#app");

/* ---------------- Einstellungen ---------------- */
const CACHE_KEY = "coal-hub-settings";
function mergeSettings(raw) {
  const s = structuredClone(DEFAULT_SETTINGS);
  if (!raw || typeof raw !== "object") return s;
  if (PALETTE.some((p) => p.key === raw.hubColor)) s.hubColor = raw.hubColor;
  for (const m of MODULES) {
    const v = raw.moduleColors?.[m.key];
    if (PALETTE.some((p) => p.key === v)) s.moduleColors[m.key] = v;
  }
  const g = Number(raw.glass);
  if (Number.isFinite(g)) s.glass = Math.min(100, Math.max(0, g));
  const okList = (l) => Array.isArray(l) && l.length && l.every((x) => x && typeof x.key === "string" && typeof x.name === "string");
  if (okList(raw.projectCategories)) s.projectCategories = raw.projectCategories.map((c) => ({ ...c, color: PALETTE.some((p) => p.key === c.color) ? c.color : "weiss" }));
  if (okList(raw.projectStatuses)) s.projectStatuses = raw.projectStatuses;
  if (typeof raw.calTodos === "boolean") s.calTodos = raw.calTodos;
  return s;
}
function loadCachedSettings() {
  try { state.settings = mergeSettings(JSON.parse(localStorage.getItem(CACHE_KEY) || "null")); } catch {}
}
async function loadSettings() {
  if (!sb || PREVIEW || !state.session) return;
  const { data, error } = await sb.from("hub_settings").select("data").maybeSingle();
  if (!error && data) {
    state.settings = mergeSettings(data.data);
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(state.settings)); } catch {}
  }
}
let saveTimer = null;
function saveSettings() {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(state.settings)); } catch {}
  clearTimeout(saveTimer);
  setSaved("Speichert …");
  saveTimer = setTimeout(async () => {
    if (!sb || PREVIEW || !state.session) { setSaved("Gespeichert (nur in diesem Browser)"); return; }
    const { error } = await sb.from("hub_settings").upsert({
      user_id: state.session.user.id, data: state.settings, updated_at: new Date().toISOString(),
    });
    setSaved(error ? "Nicht gespeichert – bitte erneut versuchen" : "Gespeichert");
  }, 500);
}
function setSaved(t) { const el = $("#saved"); if (el) el.textContent = t; }

/* ---------------- Farben & Glas ---------------- */
function accentFor(route) {
  const m = moduleByKey(route);
  return colorHex(m ? state.settings.moduleColors[m.key] : state.settings.hubColor);
}
function applyTheme() {
  const r = document.documentElement.style;
  const hex = accentFor(state.route);
  r.setProperty("--accent", hex);
  r.setProperty("--lift", (state.settings.glass / 100).toFixed(2));
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.content = "#1B1B1B";
}
const modColor = (m) => colorHex(state.settings.moduleColors[m.key]);

/* ---------------- Datum ---------------- */
function greeting(h) { return h < 5 ? "Gute Nacht" : h < 11 ? "Guten Morgen" : h < 17 ? "Hallo" : h < 22 ? "Guten Abend" : "Gute Nacht"; }

/* ---------------- Navigation ---------------- */
function rail() {
  const link = (route, ico, label, color) => {
    const cur = state.route === route ? ' aria-current="page"' : "";
    return `<a href="#/${route === "home" ? "" : route}"${cur} style="--c:${color}" aria-label="${esc(label)}">${icon(ico)}<span class="tip">${esc(label)}</span></a>`;
  };
  return `<aside class="rail"><div class="rail-in glass">
    <a href="#/" class="logo" aria-label="Startseite">${logo(34)}</a>
    ${MODULES.map((m) => link(m.key, m.icon, m.name, modColor(m))).join("")}
    <span class="sep"></span>
    ${link("einstellungen", "settings", "Einstellungen", colorHex(state.settings.hubColor))}
  </div></aside>`;
}
function topbar() {
  const m = moduleByKey(state.route);
  const title = state.route === "home" ? wordmark(20)
    : state.route === "einstellungen" ? `${icon("settings")}Einstellungen`
    : `${icon(m.icon)}${esc(m.short || m.name)}`;
  return `<header class="topbar"><div class="tb-in glass">
    ${state.route === "home" ? `<a href="#/" aria-label="Startseite">${logo(26)}</a>` : `<a href="#/" aria-label="Zur Startseite">${icon("back")}</a>`}
    <span class="title">${title}</span>
    <button type="button" data-act="sheet" aria-label="Module öffnen">${icon("grid")}</button>
  </div></header>`;
}
function openSheet() {
  const bg = document.createElement("div");
  bg.className = "sheet-bg";
  bg.innerHTML = `<div class="sheet glass" role="dialog" aria-label="Module"><div class="grab"></div><nav>
    ${MODULES.map((m) => `<a href="#/${m.key}" style="--c:${modColor(m)}"><span class="ti">${icon(m.icon)}</span>${esc(m.short || m.name)}</a>`).join("")}
    <a href="#/einstellungen" style="--c:${colorHex(state.settings.hubColor)}"><span class="ti">${icon("settings")}</span>Einstellungen</a>
  </nav></div>`;
  const close = () => bg.remove();
  bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("a")) close(); });
  document.addEventListener("keydown", function k(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", k); } });
  document.body.append(bg);
  bg.querySelector("a")?.focus();
}

/* ---------------- Ansichten ---------------- */
function viewHome() {
  const now = new Date();
  const name = state.session?.user?.user_metadata?.name || "";
  const tile = (m) => `<a class="tile glass ${m.stage === "later" ? "later" : ""}" href="#/${m.key}" style="--c:${modColor(m)}">
      <span class="ti">${icon(m.icon)}</span>
      <span><span class="tn"><span class="tn-l">${esc(m.name)}</span><span class="tn-s">${esc(m.short || m.name)}</span></span>${m.stage === "later" ? `<span class="ts">kommt später</span>` : ""}</span>
    </a>`;
  const panel = (key, title, text, sub, wide = false, html = null) => {
    const m = moduleByKey(key);
    return `<section class="panel glass ${wide ? "wide" : ""}" style="--c:${modColor(m)}">
      <h2>${icon(m.icon)}${esc(title)}<a href="#/${key}">${esc(m.short || m.name)} öffnen${icon("arrow")}</a></h2>
      ${html ?? `<p class="empty">${text}<small>${sub}</small></p>`}
    </section>`;
  };
  return `
    <div class="hello">
      <div>
        <p class="label">${WDS[now.getDay()]} · ${now.getDate()}. ${MONS[now.getMonth()]} ${now.getFullYear()}</p>
        <h1 class="day">${greeting(now.getHours())}${name ? `, ${esc(name)}` : ""}.</h1>
      </div>
      <p class="slogan">fuel what matters.</p>
    </div>
    <nav class="tiles" aria-label="Module">${MODULES.map(tile).join("")}</nav>
    <div class="today">
      ${panel("kalender", "Termine heute", "", "", false, calendar.homePanel())}
      ${panel("todos", "Heute fällig", "", "", false, todos.homePanel())}
      ${panel("habits", "Habits heute", "", "", false, habits.homePanel())}
      ${panel("projekte", "Aktive Projekte", "", "", false, projects.homePanel())}
    </div>`;
}

function viewModule(m) {
  const v1 = m.stage === "v1";
  return `
    <header class="mod-head">
      <span class="ti">${icon(m.icon)}</span>
      <div><h1>${esc(m.name)}</h1><span class="chip"><i></i>${v1 ? "Teil von Version 1 – wird gerade gebaut" : "Kommt nach Version 1"}</span></div>
    </header>
    <section class="mod-body glass">
      <p class="lead">${esc(m.intro)}</p>
      <p>${v1 ? "Dieses Modul ist angelegt und bekommt als Nächstes seinen Inhalt." : "Das Modul ist schon angelegt, damit alles an seinem Platz ist. Inhalte folgen nach Version 1."}</p>
    </section>`;
}

function viewSettings() {
  const s = state.settings;
  const swatches = (target, current) => `<div class="swatches" role="radiogroup">
    ${PALETTE.map((p) => `<button type="button" class="sw" role="radio" aria-checked="${p.key === current}" aria-label="${esc(p.name)}" title="${esc(p.name)}" style="--s:${p.hex}" data-act="color" data-target="${target}" data-color="${p.key}"></button>`).join("")}
  </div>`;
  const row = (label, ico, target, current) => `<div class="colrow" style="--c:${colorHex(current)}">
      <span class="lbl">${icon(ico)}${esc(label)}</span>${swatches(target, current)}</div>`;
  return `
    <header class="mod-head"><span class="ti">${icon("settings")}</span><div><h1>Einstellungen</h1></div></header>
    <div class="set">
      <section class="glass">
        <h2>Farben</h2>
        <p class="hint">Jeder Bereich hat genau eine Akzentfarbe. Orange ist die Farbe des Hubs.</p>
        ${row("Hub", "home", "hub", s.hubColor)}
        ${MODULES.map((m) => row(m.name, m.icon, m.key, s.moduleColors[m.key])).join("")}
      </section>
      <section class="glass">
        <h2>Glas</h2>
        <p class="hint">Der Hub bleibt dunkel. Mit dem Regler wird das Glas heller und milchiger.</p>
        <div class="range">${icon("sun")}<input type="range" min="0" max="100" step="5" value="${s.glass}" data-act="glass" aria-label="Helligkeit des Glases"></div>
      </section>
      ${calendar.settingsSection()}
      ${push.settingsSection()}
      ${todos.settingsSection()}
      ${projects.settingsSection()}
      <section class="glass">
        <div class="row-end">
          <button type="button" class="btn" data-act="reset">Farben und Glas zurücksetzen</button>
          <span class="saved" id="saved" aria-live="polite"></span>
        </div>
      </section>
      <section class="glass">
        <div class="row-end">
          <span class="saved">${esc(state.session?.user?.email || (PREVIEW ? "Vorschau ohne Anmeldung" : ""))} · Version ${APP_VERSION}</span>
          <button type="button" class="btn" data-act="logout">${icon("logout")}Abmelden</button>
        </div>
      </section>
    </div>`;
}

function viewLogin(msg = "") {
  return `<div class="embers" aria-hidden="true"><i></i><i></i><i></i></div>
  <main class="login"><form class="login-card glass" data-form="login">
    <div class="brand">${logo(46)}${wordmark(34)}</div>
    <h1>Anmelden</h1>
    <p>Mit demselben Konto wie die Gym-App.</p>
    <label class="field">E-Mail<input type="email" name="email" autocomplete="username" required></label>
    <label class="field">Passwort<input type="password" name="password" autocomplete="current-password" required></label>
    <p class="err" role="alert">${esc(msg)}</p>
    <button class="btn pri" type="submit">Anmelden</button>
    <p class="slogan">fuel what matters.</p>
  </form></main>`;
}

/* ---------------- Rendern ---------------- */
function mainHtml() {
  const m = moduleByKey(state.route);
  if (state.route === "home") return viewHome();
  if (state.route === "einstellungen") return viewSettings();
  if (state.route === "kalender") return calendar.view(state.sub);
  if (state.route === "todos") return todos.view();
  if (state.route === "habits") return habits.view(state.sub);
  if (state.route === "projekte") return projects.view(state.sub);
  if (state.route === "notizen") return notes.view(state.sub);
  return viewModule(m);
}
function render() {
  applyTheme();
  if (!state.session && !PREVIEW) { app.innerHTML = viewLogin(); return; }
  const m = moduleByKey(state.route);
  document.title = state.route === "home" ? "coal Hub" : state.route === "einstellungen" ? "Einstellungen · coal Hub" : `${m.name} · coal Hub`;
  app.innerHTML = `<div class="embers" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="shell">${rail()}<div>${topbar()}<main class="main" id="main">${mainHtml()}</main></div></div>`;
  afterRender();
}
function afterRender() { if (state.route === "projekte") projects.mount(state.sub); if (state.route === "kalender") calendar.mount(); if (state.route === "habits") habits.mount(() => renderMain()); if (state.route === "einstellungen") push.mount(() => renderMain()); }
/** Nur den Inhalt neu zeichnen und dabei Fokus, Eingabe und offene Bereiche behalten. */
function renderMain(focusSel = null) {
  const main = $("#main");
  if (!main) return render();
  const a = document.activeElement;
  let sel = focusSel, caret = null, val = null;
  if (!sel && a && main.contains(a)) {
    const dk = ["pf", "gf", "nf", "hf"].find((k) => a.dataset[k]);
    if (dk) sel = `[data-${dk}="${a.dataset[dk]}"]${a.dataset.id ? `[data-id="${a.dataset.id}"]` : ""}`;
    else if (a.dataset.act && a.dataset.i != null) sel = `[data-act="${a.dataset.act}"][data-kind="${a.dataset.kind}"][data-i="${a.dataset.i}"]`;
    else if (a.dataset.id && a.dataset.act) sel = `[data-act="${a.dataset.act}"][data-id="${a.dataset.id}"]`;
    else if (a.name && a.form?.dataset.ctx) sel = `form[data-ctx="${a.form.dataset.ctx}"]${a.form.dataset.project ? `[data-project="${a.form.dataset.project}"]` : ""} [name="${a.name}"]`;
    else if (a.name && a.form?.dataset.form) sel = `form[data-form="${a.form.dataset.form}"] [name="${a.name}"]`;
    else if (a.dataset.act) sel = `[data-act="${a.dataset.act}"]${a.dataset.f ? `[data-f="${a.dataset.f}"]` : ""}`;
    if ("selectionStart" in a) { try { caret = a.selectionStart; } catch {} }
    if ((a.tagName === "INPUT" && !["range", "date", "time", "number"].includes(a.type)) || a.tagName === "TEXTAREA") val = a.value;
  }
  const openDetails = [...main.querySelectorAll("details[open]")].map((d) => d.className);
  const y = window.scrollY;
  main.innerHTML = mainHtml();
  openDetails.forEach((c) => main.querySelector(`details.${c.split(" ").join(".")}`)?.setAttribute("open", ""));
  window.scrollTo(0, y);
  afterRender();
  if (sel) {
    const el = main.querySelector(sel);
    if (el) {
      if (val != null && el.value !== val && !focusSel) el.value = val;
      el.focus({ preventScroll: true });
      try { if (caret != null) el.setSelectionRange(caret, caret); } catch {}
    }
  }
}

function route() {
  const prev = { route: state.route, sub: state.sub };
  const [r, sub] = location.hash.replace(/^#\/?/, "").split("/");
  state.route = r === "" ? "home" : moduleByKey(r) || r === "einstellungen" ? r : "home";
  state.sub = sub ? decodeURIComponent(sub) : null;
  if (prev.route === "notizen" && prev.sub && prev.sub !== state.sub) notes.onLeave(prev.sub);
  render();
  window.scrollTo(0, 0);
}

/* ---------------- Ereignisse ---------------- */
app.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  if (act.startsWith("pset-")) { if (projects.onSettings(b, "click", saveSettings) === "render") renderMain(); return; }
  if (act.startsWith("push-")) { await push.onClick(b, () => renderMain()); return; }
  if (act.startsWith("hb-")) { if ((await habits.onClick(b)) === "render") renderMain(); return; }
  if (act.startsWith("cal-")) { if ((await calendar.onClick(b, saveSettings)) === "render") renderMain(); return; }
  if (["note-new", "note-filter", "note-delete"].includes(act)) { if ((await notes.onClick(b, state.sub)) === "render") renderMain(); return; }
  if (/^(proj|goal|link|edge|log|note)-/.test(act)) { if ((await projects.onClick(b, state.sub)) === "render") renderMain(); return; }
  if (act.startsWith("todo-type")) { await todos.onSettingsClick(b); return; }
  if (act.startsWith("todo")) { if ((await todos.onClick(b)) === "render") renderMain(); return; }
  if (act === "sheet") openSheet();
  if (act === "color") {
    const t = b.dataset.target, c = b.dataset.color;
    if (t === "hub") state.settings.hubColor = c; else state.settings.moduleColors[t] = c;
    saveSettings(); render(); setSaved("Speichert …");
  }
  if (act === "reset") { const d = structuredClone(DEFAULT_SETTINGS); Object.assign(state.settings, { hubColor: d.hubColor, moduleColors: d.moduleColors, glass: d.glass }); saveSettings(); render(); setSaved("Speichert …"); }
  if (act === "logout") { unsubscribe(); if (sb) await sb.auth.signOut(); state.session = null; render(); }
});
app.addEventListener("change", async (e) => {
  const el = e.target, act = el.dataset.act || "";
  if (el.dataset.hf) { habits.onChange(el); return; }
  if (act.startsWith("todo") && todos.onChange(el) === "render") renderMain();
  if (act.startsWith("pset-")) { if (projects.onSettings(el, "change", saveSettings) === "render") renderMain(); return; }
  if (act === "note-project" || act === "note-projfilter") { if ((await notes.onChange(el, state.sub)) === "render") renderMain(); return; }
  if (act === "proj-sort" || act === "edge-add" || el.dataset.pf || el.dataset.gf) { if ((await projects.onChange(el, state.sub)) === "render") renderMain(); }
});
app.addEventListener("input", (e) => {
  if (e.target.dataset.hf) { habits.onInput(e.target); return; }
  if (e.target.dataset.act === "todo-type-name") { todos.onSettingsInput(e.target); return; }
  if (e.target.dataset.act === "pset-name") { projects.onSettings(e.target, "input", saveSettings); return; }
  if (notes.onInput(e.target, state.sub)) return;
  if (projects.onInput(e.target, state.sub)) return;
  if (e.target.dataset.act === "glass") {
    state.settings.glass = Number(e.target.value);
    applyTheme(); saveSettings();
  }
});
app.addEventListener("submit", async (e) => {
  const f = e.target;
  if (f.dataset.form === "todo-add") { e.preventDefault(); const sel = await todos.onSubmit(f); if (sel) $(sel)?.focus(); return; }
  if (["proj-new", "goal-add", "link-add", "log-add", "note-add"].includes(f.dataset.form)) { e.preventDefault(); const sel = await projects.onSubmit(f, state.sub); if (f.dataset.form === "link-add" || f.dataset.form === "log-add") f.reset?.(); if (sel) $(sel)?.focus(); return; }
  if (f.dataset.form === "pset-add") { e.preventDefault(); projects.onSettingsAdd(f, saveSettings); renderMain(`form[data-form="pset-add"][data-kind="${f.dataset.kind}"] input`); return; }
  if (f.dataset.form === "hb-add") { e.preventDefault(); await habits.onSubmit(f); $('form[data-form="hb-add"] input')?.focus(); return; }
  if (f.dataset.form === "todo-type-add") { e.preventDefault(); await todos.onTypeAdd(f); $('form[data-form="todo-type-add"] input')?.focus(); return; }
  if (f.dataset.form !== "login") return;
  e.preventDefault();
  const err = f.querySelector(".err"), btn = f.querySelector("button");
  if (!sb) { err.textContent = "Die Verbindung zur Datenbank konnte nicht geladen werden. Seite neu laden."; return; }
  btn.disabled = true; btn.textContent = "Meldet an …"; err.textContent = "";
  const { data, error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
  if (error) {
    err.textContent = error.message?.includes("Invalid login") ? "E-Mail oder Passwort stimmt nicht." : "Anmeldung fehlgeschlagen: " + error.message;
    btn.disabled = false; btn.textContent = "Anmelden"; return;
  }
  state.session = data.session;
  await loadSettings();
  route();
  await loadAll(); subscribe();
});
addEventListener("hashchange", route);

/* ---------------- Start ---------------- */
(async () => {
  installLogoSymbol();
  loadCachedSettings();
  if (sb && !PREVIEW) {
    const { data } = await sb.auth.getSession();
    state.session = data.session;
    sb.auth.onAuthStateChange((_ev, session) => { const had = !!state.session; state.session = session; if (had !== !!session) route(); });
    if (state.session) await loadSettings();
  }
  route();
  projects.setRerender(() => renderMain());
  onData(() => {
    if (!(state.session || PREVIEW)) return;
    if (state.route === "notizen" && notes.isEditing()) { notes.refreshList(state.sub); return; }
    if (state.route === "habits" && habits.isEditing()) return; // beim Tippen nicht neu zeichnen; nach dem Verlassen des Felds kommt der Stand

    renderMain(); todos.refreshEditor(); calendar.refreshEditor();
  });
  if (state.session || PREVIEW) { await loadAll(); subscribe(); }
  // Beim Zurückkehren zur App frisch laden (z. B. Änderungen vom iPhone)
  document.addEventListener("visibilitychange", () => { if (!document.hidden && (state.session || PREVIEW) && !todos.editorOpen() && !calendar.editorOpen()) loadAll(); });
  // Uhrzeit-Linie und „Termine heute“ jede Minute nachziehen
  setInterval(() => { if (!document.hidden && ["kalender", "home", "habits"].includes(state.route) && !todos.editorOpen() && !calendar.editorOpen() && !document.activeElement?.matches?.("input, textarea, select")) renderMain(); }, 60000);
  if ("serviceWorker" in navigator && !LOCAL) navigator.serviceWorker.register("./sw.js").catch(() => {});
})();
