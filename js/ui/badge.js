/**
 * Alternativa al widget: un'app web non può mettere widget nella schermata Home dell'iPhone,
 * ma può mostrare un numero sull'icona (Badging API, iOS 16.4+ con l'app aggiunta alla Home).
 * Il numero sono gli euro che restano della quota di oggi; si aggiorna ogni volta che apri o
 * chiudi l'app, perché senza un server l'app non può ricalcolarlo da sola a mezzanotte.
 */
import { $ } from "./dom.js";
import { ctx } from "./context.js";
import { badgeEuros } from "../core/budget.js";
import { todayQuota } from "./home.js";

const supported = () => "setAppBadge" in navigator;

export function updateBadge() {
  if (!supported()) return;
  try {
    const n = ctx.store.data.settings.appBadge ? badgeEuros(todayQuota()) : 0;
    (n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  } catch (e) { /* non supportato */ }
}

export function renderBadgeSetting() {
  const on = Boolean(ctx.store.data.settings.appBadge);
  const sw = $("#cfg-badge");
  sw.checked = on && supported();
  sw.disabled = !supported() && !on;
  $("#badge-status").textContent = !supported()
    ? "Disponibile sull’iPhone con iOS 16.4 o successivo, con Finanze aggiunta alla schermata Home."
    : "Gli euro rimasti di oggi sul numerino dell’icona. Si aggiorna quando apri o chiudi l’app; a quota finita il numero sparisce.";
}

export function initBadge() {
  $("#cfg-badge").addEventListener("change", async (e) => {
    const { store, actions } = ctx;
    if (e.target.checked && "Notification" in window && Notification.permission === "default") {
      /* su iOS il numero sull'icona richiede il permesso alle notifiche */
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { actions.showToast("Serve il permesso alle notifiche per il numero sull’icona"); e.target.checked = false; return; }
    }
    store.setSetting("appBadge", e.target.checked);
    updateBadge();
    renderBadgeSetting();
  });
  document.addEventListener("visibilitychange", updateBadge);
}
