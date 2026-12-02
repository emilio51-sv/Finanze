/**
 * Promemoria serale con notifica push (vedi worker/LEGGIMI.md).
 * L'app si iscrive al server con l'ora scelta e, quando registri una spesa oggi, gli dice solo
 * "oggi ho registrato" (la data), così stasera il promemoria non arriva. Nessun importo lascia il telefono.
 */
import { $ } from "./dom.js";
import { ctx } from "./context.js";
import { PUSH_SERVER_URL, VAPID_PUBLIC_KEY } from "../config.js";
import { toLocalDateString } from "../core/dates.js";

const configured = () => Boolean(PUSH_SERVER_URL && VAPID_PUBLIC_KEY);
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const timeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Rome"; } catch (e) { return "Europe/Rome"; } };

function keyBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function post(path, body) {
  const res = await fetch(PUSH_SERVER_URL.replace(/\/$/, "") + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) { const err = new Error(`server ${res.status}`); err.status = res.status; throw err; }
}

/** Perché il promemoria non si può attivare qui, o null se si può. */
function blocker() {
  if (!configured()) return "Da configurare: serve il piccolo server descritto in worker/LEGGIMI.md.";
  if (!supported()) return "Questo browser non supporta le notifiche push.";
  if (!standalone()) return "Aggiungi APEX alla schermata Home (iOS 16.4 o successivo) e aprila da lì.";
  if (Notification.permission === "denied") return "Notifiche negate: riattivale in Impostazioni → Notifiche → APEX.";
  return null;
}

export function renderReminder() {
  const r = ctx.store.data.settings.reminder;
  const why = blocker();
  const sw = $("#cfg-reminder");
  sw.checked = r.enabled && !why;
  sw.disabled = Boolean(why) && !r.enabled;
  $("#cfg-reminder-hour").value = String(r.hour);
  $("#cfg-reminder-hour").disabled = !r.enabled;
  $("#btn-reminder-test").classList.toggle("hidden", !(r.enabled && r.endpoint && !why));
  $("#reminder-status").textContent = why || (r.enabled ? `Arriva alle ${r.hour}:00 solo se quel giorno non hai registrato nulla.` : "Una notifica la sera, solo nei giorni in cui non hai registrato nulla.");
}

async function subscribe(hour) {
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
  await post("/subscribe", { subscription: sub.toJSON(), hour, timeZone: timeZone() });
  return sub.endpoint;
}

async function enable() {
  const { store, actions } = ctx;
  if (blocker()) { renderReminder(); return; }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") { actions.showToast("Senza il permesso alle notifiche il promemoria non può arrivare"); renderReminder(); return; }
  const hour = store.data.settings.reminder.hour;
  const endpoint = await subscribe(hour);
  store.setSetting("reminder", { enabled: true, hour, endpoint });
  if (todayLogged()) notifyLogged();
  actions.showToast(`Promemoria attivo alle ${hour}:00`);
}

async function disable() {
  const { store, actions } = ctx;
  const r = store.data.settings.reminder;
  store.setSetting("reminder", { ...r, enabled: false, endpoint: null });
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (r.endpoint) await post("/unsubscribe", { endpoint: r.endpoint });
    if (sub) await sub.unsubscribe();
  } catch (e) { /* offline: il server cancellerà l'iscrizione quando il push fallirà */ }
  actions.showToast("Promemoria disattivato");
}

const todayLogged = () => {
  const today = toLocalDateString(new Date());
  return ctx.store.data.transactions.some((t) => t.date === today && !t.recurringId);
};

/** Dopo una registrazione di oggi: il server salta il promemoria di stasera. */
export function notifyLogged() {
  const r = ctx.store.data.settings.reminder;
  if (!r.enabled || !r.endpoint || !configured()) return;
  post("/logged", { endpoint: r.endpoint, date: toLocalDateString(new Date()) }).catch(() => {});
}

/** Notifica di prova subito: passa dal server, quindi verifica tutto il percorso. */
async function sendTest() {
  const { store, actions } = ctx;
  const btn = $("#btn-reminder-test");
  btn.disabled = true;
  try {
    let r = store.data.settings.reminder;
    /* riallinea l'iscrizione: se il server l'aveva persa, la ricrea */
    const endpoint = await subscribe(r.hour);
    if (endpoint !== r.endpoint) store.setSetting("reminder", { ...r, endpoint });
    await post("/test", { endpoint });
    actions.showToast("Notifica di prova inviata: arriva in pochi secondi");
  } catch (err) {
    actions.showToast(err.status === 429 ? "Hai appena provato: riprova tra un minuto" : "La prova non è partita: riprova più tardi");
  } finally { btn.disabled = false; }
}

export function initReminder() {
  $("#btn-reminder-test").addEventListener("click", sendTest);
  const hourSel = $("#cfg-reminder-hour");
  hourSel.innerHTML = Array.from({ length: 6 }, (_, i) => 18 + i).map((h) => `<option value="${h}">${h}:00</option>`).join("");
  $("#cfg-reminder").addEventListener("change", async (e) => {
    try { if (e.target.checked) await enable(); else await disable(); }
    catch (err) { ctx.actions.showToast("Il server del promemoria non risponde: riprova più tardi"); ctx.store.setSetting("reminder", { ...ctx.store.data.settings.reminder, enabled: false }); }
    renderReminder();
  });
  hourSel.addEventListener("change", async () => {
    const r = ctx.store.data.settings.reminder;
    const hour = Number(hourSel.value);
    ctx.store.setSetting("reminder", { ...r, hour });
    if (r.enabled) {
      try { await subscribe(hour); ctx.actions.showToast(`Promemoria spostato alle ${hour}:00`); }
      catch (err) { ctx.actions.showToast("Il server del promemoria non risponde: riprova più tardi"); }
    }
    renderReminder();
  });
}
