// Benachrichtigungen (Web-Push) für Erinnerungen: pro Gerät einschalten, Probe senden, Geräte verwalten.
// Der Server (Edge Function „reminders“) schickt jede Minute fällige Erinnerungen an alle eingeschalteten Geräte.
import { icon } from "./icons.js";
import { sb, PREVIEW, LOCAL, state, esc, toast } from "./core.js";

const st = { loaded: false, loading: false, devices: [], endpoint: null, busy: false };
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const ub64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

function deviceName() {
  const ua = navigator.userAgent;
  const dev = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows-PC" : "Gerät";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? (standalone() ? "App" : "Safari") : "";
  return br ? `${dev} · ${br}` : dev;
}

async function load(rerender) {
  if (st.loading || PREVIEW || !sb || !state.session) return;
  st.loading = true;
  try {
    const { data } = await sb.from("push_subscriptions").select("id,endpoint,device,last_ok,created_at").order("created_at");
    st.devices = data || [];
    if (supported() && !LOCAL) {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      st.endpoint = sub?.endpoint || null;
    }
  } finally { st.loading = false; st.loaded = true; rerender(); }
}

export function settingsSection() {
  let status = "", actions = "";
  if (PREVIEW || LOCAL) status = `<p class="hint">In der lokalen Vorschau gibt es keine Benachrichtigungen.</p>`;
  else if (!supported()) {
    status = isIOS() && !standalone()
      ? `<p class="hint">Auf dem iPhone kommen Benachrichtigungen nur in der installierten App: In Safari auf „Teilen“ → „Zum Home-Bildschirm“, dann den Hub von dort öffnen und hier einschalten.</p>`
      : `<p class="hint">Dieser Browser kann keine Benachrichtigungen empfangen.</p>`;
  } else {
    const here = st.endpoint && st.devices.some((d) => d.endpoint === st.endpoint);
    const denied = Notification.permission === "denied";
    status = denied ? `<p class="warn">Benachrichtigungen sind für den Hub blockiert. Erlaube sie in den Einstellungen des Browsers bzw. am iPhone unter Einstellungen → Mitteilungen → coal.</p>`
      : here ? `<p class="hint">${icon("bell")} Auf diesem Gerät eingeschaltet.</p>`
      : `<p class="hint">Auf diesem Gerät noch aus. Erinnerungen kommen nur auf Geräte, auf denen du sie einschaltest.</p>`;
    actions = `<div class="row-end" style="justify-content:flex-start;margin-bottom:14px;gap:8px">
      ${here ? `<button type="button" class="btn sm" data-act="push-off" ${st.busy ? "disabled" : ""}>Auf diesem Gerät ausschalten</button>`
        : `<button type="button" class="btn pri sm" data-act="push-on" ${st.busy || denied ? "disabled" : ""}>${icon("bell")}Auf diesem Gerät einschalten</button>`}
      ${st.devices.length ? `<button type="button" class="btn sm" data-act="push-test" ${st.busy ? "disabled" : ""}>Probe senden</button>` : ""}
    </div>`;
  }
  const list = st.devices.length ? `<ul class="ccals pdev">${st.devices.map((d) => `<li style="--e:var(--accent)"><i></i><span>${esc(d.device || "Gerät")}${d.endpoint === st.endpoint ? ` <small class="label">dieses Gerät</small>` : ""}</span>
      <button type="button" class="icon-btn" data-act="push-del" data-id="${d.id}" aria-label="${esc(d.device || "Gerät")} entfernen">${icon("trash")}</button></li>`).join("")}</ul>` : "";
  return `<section class="glass">
    <h2>Benachrichtigungen</h2>
    <p class="hint">To-dos vom Typ „Erinnerung“ melden sich zur eingestellten Uhrzeit (Tag + Uhrzeit, sonst Deadline + Uhrzeit) auf allen eingeschalteten Geräten.</p>
    ${status}${actions}${list}
  </section>`;
}

export async function onClick(b, rerender) {
  const act = b.dataset.act;
  if (act === "push-on") {
    st.busy = true; rerender();
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { toast("Ohne Erlaubnis kann der Hub keine Benachrichtigungen schicken."); return; }
      const { data, error } = await sb.functions.invoke("reminders", { body: { action: "vapid" } });
      if (error || !data?.publicKey) throw new Error("Schlüssel nicht erhalten");
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ub64(data.publicKey) });
      const j = sub.toJSON();
      const { error: e2 } = await sb.from("push_subscriptions").upsert({ user_id: state.session.user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, device: deviceName() }, { onConflict: "endpoint" });
      if (e2) throw e2;
      st.endpoint = j.endpoint;
      toast("Benachrichtigungen eingeschaltet");
    } catch (e) { toast("Einschalten fehlgeschlagen – " + (e.message || "bitte erneut versuchen")); }
    finally { st.busy = false; await load(rerender); }
  }
  if (act === "push-off") {
    st.busy = true; rerender();
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
      st.endpoint = null;
      toast("Benachrichtigungen auf diesem Gerät ausgeschaltet");
    } finally { st.busy = false; await load(rerender); }
  }
  if (act === "push-del") {
    await sb.from("push_subscriptions").delete().eq("id", b.dataset.id);
    await load(rerender);
  }
  if (act === "push-test") {
    st.busy = true; rerender();
    const { data, error } = await sb.functions.invoke("reminders", { body: { action: "test" } });
    st.busy = false; rerender();
    if (error || !data?.ok) toast("Probe nicht angekommen" + (data?.errors?.[0] ? " – " + data.errors[0] : ""));
    else toast(`Probe an ${data.ok} ${data.ok === 1 ? "Gerät" : "Geräte"} geschickt`);
  }
}

/** Beim Öffnen der Einstellungen einmal den Stand laden. */
export function mount(rerender) { if (!st.loaded && !st.loading) load(rerender); }
