// coal Hub – Abgleich mit Apple Kalender (iCloud CalDAV) in beide Richtungen.
// Aufruf: aus der App (mit Anmelde-Token) oder alle 10 Minuten per Cron (Header x-cron-secret).
// Zugangsdaten nur als Secrets: APPLE_ID, APPLE_APP_PASSWORD (app-spezifisches Passwort).
// Verbundenes Konto und Cron-Schlüssel liegen in private.calendar_owner (nur über public.calendar_owner() für service_role lesbar).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const ROOT = "https://caldav.icloud.com";
const SYSTEM_NAME = "System";
const DAY = 86400000;

/* ---------------- XML (bewusst schlicht: Namensraum-Präfixe entfernen, dann suchen) ---------------- */
const stripNs = (x: string) => x.replace(/<(\/?)[A-Za-z0-9_-]+:/g, "<$1").replace(/\sxmlns(:[A-Za-z0-9_-]+)?="[^"]*"/g, "");
const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#13;/g, "\r").replace(/&#10;/g, "\n").replace(/&amp;/g, "&");
const tag = (x: string, name: string) => { const m = x.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`)); return m ? m[1] : null; };
const responses = (x: string) => [...stripNs(x).matchAll(/<response(?:\s[^>]*)?>([\s\S]*?)<\/response>/g)].map((m) => m[1]);
const hrefOf = (r: string) => decode((tag(r, "href") || "").trim());

/* ---------------- HTTP ---------------- */
function authHeader() {
  const id = Deno.env.get("APPLE_ID"), pw = Deno.env.get("APPLE_APP_PASSWORD");
  if (!id || !pw) return null;
  return "Basic " + btoa(`${id}:${pw}`);
}
async function dav(method: string, url: string, body?: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: authHeader()!, "Content-Type": "application/xml; charset=utf-8", ...headers },
    body,
    redirect: "follow",
  });
  const text = await res.text();
  return { status: res.status, text, headers: res.headers, url: res.url };
}
const abs = (base: string, href: string) => new URL(href, base).toString();

/* ---------------- Zeit ---------------- */
function tzOffsetMs(tz: string, utcMs: number) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs;
}
function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  try {
    const o1 = tzOffsetMs(tz, guess);
    const o2 = tzOffsetMs(tz, guess - o1);
    return guess - o2;
  } catch { return guess; }
}
type DT = { date?: string; ms?: number };
function parseDT(value: string, params: Record<string, string>): DT {
  const v = value.trim();
  if (params.VALUE === "DATE" || /^\d{8}$/.test(v)) return { date: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` };
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return {};
  const [, y, mo, d, h, mi, s, z] = m;
  if (z) return { ms: Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) };
  return { ms: zonedToUtc(+y, +mo, +d, +h, +mi, +s, params.TZID || "Europe/Berlin") };
}
const icsUtc = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsDate = (s: string) => s.replace(/-/g, "");
const addDaysStr = (s: string, n: number) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function durationMs(v: string) {
  const m = v.match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  const [, sign, w, d, h, mi, s] = m;
  const ms = ((+(w || 0) * 7 + +(d || 0)) * 86400 + +(h || 0) * 3600 + +(mi || 0) * 60 + +(s || 0)) * 1000;
  return sign === "-" ? -ms : ms;
}

/* ---------------- iCalendar ---------------- */
type Prop = { name: string; params: Record<string, string>; value: string; raw: string };
function unfold(ics: string) { return ics.replace(/\r?\n[ \t]/g, "").split(/\r?\n/); }
function parseLine(line: string): Prop | null {
  const i = line.indexOf(":");
  if (i < 0) return null;
  const head = line.slice(0, i), value = line.slice(i + 1);
  const [name, ...ps] = head.split(";");
  const params: Record<string, string> = {};
  ps.forEach((p) => { const [k, v] = p.split("="); if (k) params[k.toUpperCase()] = (v || "").replace(/^"|"$/g, ""); });
  return { name: name.toUpperCase(), params, value, raw: line };
}
const unesc = (s: string) => s.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
function fold(line: string) {
  const out: string[] = []; let cur = "";
  for (const ch of line) { if (new TextEncoder().encode(cur + ch).length > 74) { out.push(cur); cur = " " + ch; } else cur += ch; }
  out.push(cur); return out.join("\r\n");
}
function vevents(ics: string) {
  const lines = unfold(ics);
  const evs: Prop[][] = []; let cur: Prop[] | null = null; let depth = 0;
  for (const l of lines) {
    if (l === "BEGIN:VEVENT") { cur = []; depth = 0; continue; }
    if (l === "END:VEVENT") { if (cur) evs.push(cur); cur = null; continue; }
    if (!cur) continue;
    if (l.startsWith("BEGIN:")) { depth++; continue; }   // VALARM usw. überspringen
    if (l.startsWith("END:")) { depth--; continue; }
    if (depth > 0) continue;
    const p = parseLine(l); if (p) cur.push(p);
  }
  return evs;
}

type Ev = { uid: string; instance: string; title: string; location: string | null; notes: string | null; all_day: boolean; start_at: string | null; end_at: string | null; start_date: string | null; end_date: string | null; recurring: boolean };

/** Einfache Wiederholungen selbst ausrollen, falls der Server nicht expandiert hat. */
function expandRRule(rrule: string, start: DT, end: DT, winStart: number, winEnd: number, exdates: Set<string>) {
  const r = Object.fromEntries(rrule.split(";").map((x) => x.split("=")));
  const freq = r.FREQ, interval = +(r.INTERVAL || 1), count = r.COUNT ? +r.COUNT : Infinity;
  const until = r.UNTIL ? parseDT(r.UNTIL, {}) : null;
  const untilMs = until?.ms ?? (until?.date ? Date.parse(until.date + "T23:59:59Z") : Infinity);
  const days = r.BYDAY ? r.BYDAY.split(",").map((d: string) => ["SU", "MO", "TU", "WE", "TH", "FR", "SA"].indexOf(d.slice(-2))) : null;
  const isDate = !!start.date;
  const s0 = isDate ? Date.parse(start.date + "T00:00:00Z") : start.ms!;
  const len = isDate ? (end.date ? Date.parse(end.date + "T00:00:00Z") - s0 : DAY) : (end.ms ?? s0) - s0;
  const out: number[] = [];
  let n = 0;
  const push = (t: number) => { n++; if (t > untilMs || n > count) return false; if (t + len >= winStart && t <= winEnd) out.push(t); return true; };
  const step = (t: number, k: number) => {
    const d = new Date(t);
    if (freq === "DAILY") d.setUTCDate(d.getUTCDate() + k);
    else if (freq === "WEEKLY") d.setUTCDate(d.getUTCDate() + 7 * k);
    else if (freq === "MONTHLY") d.setUTCMonth(d.getUTCMonth() + k);
    else if (freq === "YEARLY") d.setUTCFullYear(d.getUTCFullYear() + k);
    return d.getTime();
  };
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq)) return { times: [s0], len };
  if (freq === "WEEKLY" && days) {
    // Wochenbeginn (Montag) mit der Uhrzeit des ersten Termins
    const weekStart = s0 - ((new Date(s0).getUTCDay() + 6) % 7) * DAY;
    const order = [...days].map((d) => (d + 6) % 7).sort((a, b) => a - b); // 0 = Montag
    for (let w = 0; w < 1000; w++) {
      const base = weekStart + w * interval * 7 * DAY;
      if (base > winEnd || base > untilMs) break;
      for (const off of order) {
        const tt = base + off * DAY;
        if (tt < s0) continue;
        if (!push(tt)) return { times: out.filter((t) => !exdates.has(new Date(t).toISOString().slice(0, isDate ? 10 : 16))), len };
      }
    }
  } else {
    for (let i = 0, t = s0; i < 2000 && t <= winEnd && t <= untilMs; i++, t = step(s0, i * interval)) {
      if (!push(t)) break;
    }
  }
  return { times: out.filter((t) => !exdates.has(new Date(t).toISOString().slice(0, isDate ? 10 : 16))), len };
}

function toEvents(ics: string, winStart: number, winEnd: number): Ev[] {
  const out: Ev[] = [];
  const all = vevents(ics);
  const overrides = new Set(all.filter((p) => p.some((x) => x.name === "RECURRENCE-ID")).map((p) => p.find((x) => x.name === "UID")?.value + "|" + p.find((x) => x.name === "RECURRENCE-ID")?.value));
  for (const props of all) {
    const get = (n: string) => props.find((p) => p.name === n);
    const uid = get("UID")?.value; const ds = get("DTSTART");
    if (!uid || !ds) continue;
    const start = parseDT(ds.value, ds.params);
    const de = get("DTEND"), du = get("DURATION");
    let end: DT = de ? parseDT(de.value, de.params) : {};
    if (!de && du) end = start.date ? { date: addDaysStr(start.date, Math.round(durationMs(du.value) / DAY)) } : { ms: start.ms! + durationMs(du.value) };
    if (!de && !du) end = start.date ? { date: addDaysStr(start.date, 1) } : { ms: start.ms };
    const rid = get("RECURRENCE-ID"), rrule = get("RRULE");
    const base = { uid, title: unesc(get("SUMMARY")?.value || ""), location: get("LOCATION") ? unesc(get("LOCATION")!.value) : null, notes: get("DESCRIPTION") ? unesc(get("DESCRIPTION")!.value) : null };
    const mk = (startMs: number | null, len: number, instance: string, recurring: boolean, startDate?: string): Ev => start.date
      ? { ...base, instance, recurring, all_day: true, start_at: null, end_at: null, start_date: startDate!, end_date: addDaysStr(startDate!, Math.max(1, Math.round(len / DAY))) }
      : { ...base, instance, recurring, all_day: false, start_at: new Date(startMs!).toISOString(), end_at: new Date(startMs! + len).toISOString(), start_date: null, end_date: null };
    if (rid) {
      const len = start.date ? (end.date ? Date.parse(end.date) - Date.parse(start.date) : DAY) : (end.ms ?? start.ms!) - start.ms!;
      out.push(mk(start.ms ?? null, len, rid.value, true, start.date));
    } else if (rrule) {
      const ex = new Set<string>();
      props.filter((p) => p.name === "EXDATE").forEach((p) => p.value.split(",").forEach((v) => { const t = parseDT(v, p.params); if (t.ms) ex.add(new Date(t.ms).toISOString().slice(0, 16)); if (t.date) ex.add(t.date); }));
      const { times, len } = expandRRule(rrule.value, start, end, winStart, winEnd, ex);
      for (const t of times) {
        const inst = start.date ? icsDate(new Date(t).toISOString().slice(0, 10)) : icsUtc(t);
        if (overrides.has(uid + "|" + inst)) continue;
        out.push(mk(t, len, inst, true, new Date(t).toISOString().slice(0, 10)));
      }
    } else {
      const len = start.date ? (end.date ? Date.parse(end.date) - Date.parse(start.date) : DAY) : (end.ms ?? start.ms!) - start.ms!;
      out.push(mk(start.ms ?? null, len, "", false, start.date));
    }
  }
  return out;
}

function buildIcs(e: any, existing?: string) {
  const dtLines = e.all_day
    ? [`DTSTART;VALUE=DATE:${icsDate(e.start_date)}`, `DTEND;VALUE=DATE:${icsDate(e.end_date || addDaysStr(e.start_date, 1))}`]
    : [`DTSTART:${icsUtc(Date.parse(e.start_at))}`, `DTEND:${icsUtc(Date.parse(e.end_at || e.start_at))}`];
  const fields = [...dtLines, `SUMMARY:${esc(e.title || "")}`, ...(e.location ? [`LOCATION:${esc(e.location)}`] : []), ...(e.notes ? [`DESCRIPTION:${esc(e.notes)}`] : [])];
  const stamp = `DTSTAMP:${icsUtc(Date.now())}`, mod = `LAST-MODIFIED:${icsUtc(Date.now())}`;
  if (existing) {
    // Vorhandene Datei behalten (Erinnerungen, Teilnehmer …), nur unsere Felder ersetzen
    const lines = unfold(existing);
    const out: string[] = []; let inEv = false, depth = 0, inserted = false;
    for (const l of lines) {
      if (l === "BEGIN:VEVENT") { inEv = true; depth = 0; out.push(l); continue; }
      if (inEv && l === "END:VEVENT") { if (!inserted) out.push(...fields, mod); inEv = false; out.push(l); continue; }
      if (inEv && l.startsWith("BEGIN:")) { if (!inserted) { out.push(...fields, mod); inserted = true; } depth++; out.push(l); continue; }
      if (inEv && l.startsWith("END:")) { depth--; out.push(l); continue; }
      if (inEv && depth === 0 && /^(DTSTART|DTEND|DURATION|SUMMARY|LOCATION|DESCRIPTION|LAST-MODIFIED)[;:]/i.test(l)) continue;
      if (l) out.push(l);
    }
    return out.map(fold).join("\r\n") + "\r\n";
  }
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//coal//Hub//DE", "CALSCALE:GREGORIAN", "BEGIN:VEVENT", `UID:${e.uid}`, stamp, mod, ...fields, "END:VEVENT", "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}

/* ---------------- Ablauf ---------------- */
async function discover() {
  const p1 = await dav("PROPFIND", ROOT + "/", `<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>`, { Depth: "0" });
  if (p1.status === 401) throw new Error("Apple hat die Anmeldung abgelehnt. Apple-ID oder app-spezifisches Passwort prüfen.");
  const principal = tag(tag(stripNs(p1.text), "current-user-principal") || "", "href");
  if (!principal) throw new Error("Apple-Konto nicht gefunden (Status " + p1.status + ").");
  const principalUrl = abs(p1.url || ROOT, decode(principal.trim()));
  const p2 = await dav("PROPFIND", principalUrl, `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>`, { Depth: "0" });
  const home = tag(tag(stripNs(p2.text), "calendar-home-set") || "", "href");
  if (!home) throw new Error("Kalender-Verzeichnis nicht gefunden.");
  return abs(p2.url || principalUrl, decode(home.trim()));
}
async function listCalendars(home: string) {
  const r = await dav("PROPFIND", home, `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/" xmlns:cs="http://calendarserver.org/ns/"><d:prop><d:displayname/><d:resourcetype/><a:calendar-color/><cs:getctag/><c:supported-calendar-component-set/></d:prop></d:propfind>`, { Depth: "1" });
  return responses(r.text).map((x) => {
    const rt = tag(x, "resourcetype") || "";
    const comps = tag(x, "supported-calendar-component-set") || "";
    if (!/<calendar\b/.test(rt) || (comps && !/VEVENT/.test(comps))) return null;
    const color = (tag(x, "calendar-color") || "").trim().slice(0, 7) || null;
    return { href: abs(home, hrefOf(x)), name: decode((tag(x, "displayname") || "Kalender").trim()), color, ctag: (tag(x, "getctag") || "").trim() || null };
  }).filter(Boolean) as { href: string; name: string; color: string | null; ctag: string | null }[];
}
async function makeSystemCalendar(home: string) {
  const href = home.replace(/\/?$/, "/") + "coal-system-" + crypto.randomUUID().slice(0, 8) + "/";
  const r = await dav("MKCALENDAR", href, `<?xml version="1.0"?><c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:set><d:prop><d:displayname>${SYSTEM_NAME}</d:displayname><a:calendar-color>#FF6A1FFF</a:calendar-color><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set></d:prop></d:set></c:mkcalendar>`);
  if (r.status >= 300) throw new Error("Kalender „System“ konnte nicht angelegt werden (Status " + r.status + ").");
  return href;
}
async function fetchEvents(calHref: string, ws: number, we: number) {
  const s = icsUtc(ws), e = icsUtc(we);
  const body = `<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data><c:expand start="${s}" end="${e}"/></c:calendar-data></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${s}" end="${e}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
  const r = await dav("REPORT", calHref, body, { Depth: "1" });
  if (r.status >= 300) throw new Error("Termine konnten nicht geladen werden (Status " + r.status + ").");
  return responses(r.text).map((x) => ({ href: abs(calHref, hrefOf(x)), etag: (tag(x, "getetag") || "").trim().replace(/&quot;/g, '"'), ics: decode(tag(x, "calendar-data") || "") })).filter((x) => x.ics.includes("BEGIN:VEVENT"));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // Wer ruft auf? Nur das eine verbundene Konto (private.calendar_owner) – per Cron-Schlüssel oder eigener Anmeldung.
  const { data: ownerRows } = await admin.rpc("calendar_owner");
  const owner = Array.isArray(ownerRows) ? ownerRows[0] : ownerRows;
  if (!owner?.user_id) return json({ ok: false, error: "Kein Konto mit dem Apple Kalender verbunden." }, 403);
  let userId: string | null = null;
  const cron = req.headers.get("x-cron-secret");
  if (cron) { if (cron === owner.cron_token) userId = owner.user_id; }
  else {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    userId = data.user?.id || null;
    if (userId && userId !== owner.user_id) return json({ ok: false, error: "Dieses Konto ist nicht mit dem Apple Kalender verbunden." }, 403);
  }
  if (!userId) return json({ ok: false, error: "Nicht angemeldet." }, 401);

  const state = async (patch: Record<string, unknown>) => { await admin.from("calendar_sync_state").upsert({ user_id: userId, updated_at: new Date().toISOString(), ...patch }); };
  if (!authHeader()) { await state({ last_run: new Date().toISOString(), last_error: "not_configured" }); return json({ ok: false, error: "not_configured" }); }

  const now = Date.now(), ws = now - 60 * DAY, we = now + 400 * DAY;
  let pushed = 0, pulled = 0;
  try {
    const home = await discover();
    let cals = await listCalendars(home);
    if (!cals.some((c) => c.name === SYSTEM_NAME)) { await makeSystemCalendar(home); cals = await listCalendars(home); }

    // Kalender speichern
    const { data: known } = await admin.from("calendars").select("*").eq("user_id", userId);
    const keep: string[] = [];
    for (const [i, c] of cals.entries()) {
      const ex = known?.find((k) => k.href === c.href);
      const row = { user_id: userId, href: c.href, name: c.name, color: c.color, ctag: c.ctag, is_system: c.name === SYSTEM_NAME, sort: i };
      if (ex) { await admin.from("calendars").update(row).eq("id", ex.id); keep.push(ex.id); }
      else { const { data } = await admin.from("calendars").insert(row).select("id").single(); if (data) keep.push(data.id); }
    }
    const gone = (known || []).filter((k) => !keep.includes(k.id)).map((k) => k.id);
    if (gone.length) await admin.from("calendars").delete().in("id", gone);
    const { data: calRows } = await admin.from("calendars").select("*").eq("user_id", userId);
    const system = calRows!.find((c) => c.is_system)!;

    // 1) Änderungen aus dem Hub nach Apple
    const { data: dirty } = await admin.from("events").select("*").eq("user_id", userId).or("dirty.eq.true,deleted.eq.true");
    for (const e of dirty || []) {
      if (e.recurring) { await admin.from("events").update({ dirty: false, deleted: false }).eq("id", e.id); continue; }
      if (e.deleted) {
        if (e.href) {
          const d = await dav("DELETE", e.href, undefined, e.etag ? { "If-Match": e.etag } : {});
          if (d.status >= 300 && d.status !== 404 && d.status !== 410) continue; // Apple hat abgelehnt: nicht lokal löschen, sonst kommt der Termin zurück
        }
        await admin.from("events").delete().eq("id", e.id); pushed++; continue;
      }
      const cal = calRows!.find((c) => c.id === e.calendar_id) || system;
      const href = e.href || cal.href.replace(/\/?$/, "/") + encodeURIComponent(e.uid) + ".ics";
      let existing: string | undefined;
      if (e.href) { const g = await dav("GET", e.href); if (g.status < 300) existing = g.text; }
      const ics = buildIcs(e, existing);
      const r = await dav("PUT", href, ics, { "Content-Type": "text/calendar; charset=utf-8", ...(e.href && e.etag ? { "If-Match": e.etag } : e.href ? {} : { "If-None-Match": "*" }) });
      if (r.status < 300) { await admin.from("events").update({ href, etag: r.headers.get("etag"), calendar_id: cal.id, dirty: false, synced_at: new Date().toISOString() }).eq("id", e.id); pushed++; }
      else if (r.status === 412) await admin.from("events").update({ dirty: false }).eq("id", e.id); // in Apple inzwischen geändert: Apple gewinnt
    }

    // 2) Termine aus Apple in den Hub
    const { data: allLocal } = await admin.from("events").select("id,uid,instance,calendar_id,etag,href,title,location,notes,all_day,start_at,end_at,start_date,end_date,dirty,deleted").eq("user_id", userId);
    const byKey = new Map((allLocal || []).map((x) => [x.uid + "|" + x.instance, x]));
    const t = (v: string | null) => (v ? Date.parse(v) : null);
    const same = (a: any, b: any) => a.etag === b.etag && a.href === b.href && a.calendar_id === b.calendar_id && a.title === b.title && (a.location ?? null) === (b.location ?? null)
      && (a.notes ?? null) === (b.notes ?? null) && a.all_day === b.all_day && t(a.start_at) === t(b.start_at) && t(a.end_at) === t(b.end_at)
      && (a.start_date ?? null) === (b.start_date ?? null) && (a.end_date ?? null) === (b.end_date ?? null) && !a.deleted;
    for (const cal of calRows!) {
      const items = await fetchEvents(cal.href, ws, we);
      const seen = new Set<string>();
      const rows: any[] = [];
      for (const it of items) for (const ev of toEvents(it.ics, ws, we)) {
        const key = ev.uid + "|" + ev.instance;
        seen.add(key);
        const ex = byKey.get(key);
        if (ex?.dirty) continue; // ungesendete Änderung aus dem Hub nicht überschreiben
        const row = { ...ev, user_id: userId, calendar_id: cal.id, href: it.href, etag: it.etag || null, dirty: false, deleted: false, synced_at: new Date().toISOString() };
        if (ex && same(ex, row)) continue; // unverändert: nichts schreiben (spart Live-Meldungen)
        rows.push(row);
      }
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await admin.from("events").upsert(rows.slice(i, i + 500), { onConflict: "user_id,uid,instance" });
        if (error) throw new Error("Speichern fehlgeschlagen: " + error.message);
      }
      pulled += rows.length;
      // In Apple gelöschte Termine entfernen (nur im Abgleichs-Zeitraum, nie ungesendete Hub-Änderungen)
      const { data: local } = await admin.from("events").select("id,uid,instance,start_at,start_date,dirty,href").eq("user_id", userId).eq("calendar_id", cal.id);
      const wsIso = new Date(ws).toISOString(), wsDate = wsIso.slice(0, 10);
      const del = (local || []).filter((x) => x.href && !x.dirty && !seen.has(x.uid + "|" + x.instance) && ((x.start_at && x.start_at >= wsIso) || (x.start_date && x.start_date >= wsDate))).map((x) => x.id);
      for (let i = 0; i < del.length; i += 200) await admin.from("events").delete().in("id", del.slice(i, i + 200));
    }

    await state({ last_run: new Date().toISOString(), last_ok: new Date().toISOString(), last_error: null, pushed, pulled });
    return json({ ok: true, pushed, pulled, calendars: calRows!.length });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await state({ last_run: new Date().toISOString(), last_error: msg });
    return json({ ok: false, error: msg }, 200);
  }
});
