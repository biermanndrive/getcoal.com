// coal Hub – Erinnerungen per Web-Push.
// Jede Minute per Cron (Header x-cron-secret): offene To-dos vom Typ „Erinnerung“, deren Zeitpunkt (Tag + Uhrzeit,
// sonst Deadline + Uhrzeit, Europe/Berlin) erreicht ist, gehen an alle Geräte des Kontos – jede nur einmal.
// Aus der App: { action: "vapid" } liefert den öffentlichen Schlüssel, { action: "test" } schickt eine Probe-Nachricht.
// Die VAPID-Schlüssel erzeugt die Funktion beim ersten Aufruf selbst; der private Teil bleibt in private.push_vapid.
// Verschlüsselung nach RFC 8291 (aes128gcm) und VAPID nach RFC 8292, nur mit WebCrypto.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const TZ = "Europe/Berlin";
const SUBJECT = "https://biermanndrive.github.io/getcoal.com/";
const LATE_LIMIT = 30 * 60 * 1000; // ältere verpasste Erinnerungen nicht mehr nachschicken

/* ---------- Hilfen ---------- */
const enc = new TextEncoder();
const b64u = (buf: ArrayBuffer | Uint8Array) => {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ""; for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const ub64 = (s: string) => {
  const p = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  return Uint8Array.from(atob(p), (c) => c.charCodeAt(0));
};
const concat = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

/** Berliner Ortszeit (Tag + Uhrzeit) als Zeitpunkt. */
function berlinToUtc(day: string, time: string) {
  const [y, m, d] = day.split("-").map(Number), [h, mi] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const off = (t: number) => {
    const f = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  const o1 = off(guess);
  return guess - off(guess - o1);
}

/* ---------- VAPID ---------- */
type Vapid = { publicKey: string; privateKey: CryptoKey };
async function vapid(admin: any): Promise<Vapid> {
  let { data } = await admin.rpc("push_vapid_get");
  let row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const pub = b64u(await crypto.subtle.exportKey("raw", kp.publicKey));
    const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
    await admin.rpc("push_vapid_init", { p_public: pub, p_private: jwk });
    ({ data } = await admin.rpc("push_vapid_get"));
    row = Array.isArray(data) ? data[0] : data;
  }
  const privateKey = await crypto.subtle.importKey("jwk", row.private_jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return { publicKey: row.public_key, privateKey };
}
async function vapidHeader(v: Vapid, endpoint: string) {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, v.privateKey, enc.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${v.publicKey}`;
}

/* ---------- Verschlüsselung (RFC 8291, aes128gcm) ---------- */
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bits: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bits));
}
async function encrypt(payload: string, p256dh: string, auth: string) {
  const uaPublic = ub64(p256dh), authSecret = ub64(auth);
  const as = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 96);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(enc.encode(payload), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // Datensatzgröße 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, ct);
}

/** Eine Nachricht an ein Gerät. Liefert "gone", wenn das Abo nicht mehr gilt. */
async function send(v: Vapid, sub: any, msg: Record<string, unknown>) {
  const body = await encrypt(JSON.stringify(msg), sub.p256dh, sub.auth);
  const r = await fetch(sub.endpoint, {
    method: "POST",
    headers: { Authorization: await vapidHeader(v, sub.endpoint), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "3600", Urgency: "high" },
    body,
  });
  if (r.status === 404 || r.status === 410) return "gone";
  if (!r.ok) throw new Error(`Push ${r.status}: ${(await r.text()).slice(0, 120)}`);
  return "ok";
}
async function sendAll(admin: any, v: Vapid, userId: string, msg: Record<string, unknown>) {
  const { data: subs } = await admin.from("push_subscriptions").select("*").eq("user_id", userId);
  let ok = 0; const errors: string[] = [];
  for (const s of subs || []) {
    try {
      const res = await send(v, s, msg);
      if (res === "gone") await admin.from("push_subscriptions").delete().eq("id", s.id);
      else { ok++; await admin.from("push_subscriptions").update({ last_ok: new Date().toISOString() }).eq("id", s.id); }
    } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
  }
  return { ok, devices: (subs || []).length, errors };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  let body: any = {};
  try { body = await req.json(); } catch { /* leer */ }
  const v = await vapid(admin);

  if (body.action === "vapid") return json({ ok: true, publicKey: v.publicKey });

  // Cron: fällige Erinnerungen verschicken
  const cron = req.headers.get("x-cron-secret");
  if (cron) {
    const { data: ownerRows } = await admin.rpc("calendar_owner");
    const owner = Array.isArray(ownerRows) ? ownerRows[0] : ownerRows;
    if (!owner || cron !== owner.cron_token) return json({ ok: false, error: "Nicht erlaubt" }, 403);
    const { data: types } = await admin.from("todo_types").select("id,user_id").eq("kind", "erinnerung");
    const typeIds = (types || []).map((t) => t.id);
    if (!typeIds.length) return json({ ok: true, sent: 0 });
    const now = Date.now();
    const from = new Date(now - 2 * 86400000).toISOString().slice(0, 10), to = new Date(now + 86400000).toISOString().slice(0, 10);
    const { data: todos } = await admin.from("todos").select("id,user_id,title,day,day_time,deadline_date,deadline_time,note")
      .in("type_id", typeIds).is("done_at", null)
      .or(`and(day.gte.${from},day.lte.${to},day_time.not.is.null),and(deadline_date.gte.${from},deadline_date.lte.${to},deadline_time.not.is.null)`);
    let sent = 0;
    for (const t of todos || []) {
      const fire = t.day && t.day_time ? berlinToUtc(t.day, t.day_time) : berlinToUtc(t.deadline_date, t.deadline_time);
      if (fire > now || now - fire > LATE_LIMIT) continue;
      const { data: fresh } = await admin.rpc("push_mark_sent", { p_todo: t.id, p_fire: new Date(fire).toISOString() });
      if (!fresh) continue; // schon verschickt
      const hhmm = (t.day_time || t.deadline_time || "").slice(0, 5);
      const res = await sendAll(admin, v, t.user_id, { title: t.title, body: `Erinnerung · ${hhmm} Uhr${t.note ? " – " + String(t.note).slice(0, 120) : ""}`, tag: `todo-${t.id}`, url: "./#/todos" });
      if (res.ok === 0) await admin.rpc("push_unmark_sent", { p_todo: t.id }); // nichts angekommen: Markierung zurücknehmen, nächste Minute neu versuchen (bis LATE_LIMIT)
      sent += res.ok;
    }
    return json({ ok: true, sent });
  }

  // Aus der App (angemeldet): Probe-Nachricht
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data } = token ? await admin.auth.getUser(token) : { data: { user: null } };
  const userId = data.user?.id;
  if (!userId) return json({ ok: false, error: "Nicht angemeldet." }, 401);
  if (body.action === "test") {
    const res = await sendAll(admin, v, userId, { title: "coal Hub", body: "So sehen Erinnerungen aus. fuel what matters.", tag: "test", url: "./#/einstellungen" });
    return json({ ok: res.ok > 0, ...res });
  }
  return json({ ok: false, error: "Unbekannte Aktion" }, 400);
});
