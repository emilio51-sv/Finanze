/**
 * Numero sull'icona dell'app (Badging API, iOS 16.4+ con l'app aggiunta alla Home).
 * Sull'iPhone quel numero si legge come "notifiche da guardare", quindi APEX lo usa solo così:
 * il service worker mette 1 quando arriva il promemoria serale (sw.js) e l'app lo toglie
 * appena la apri. Prima mostrava gli euro rimasti di oggi, ma era un numero senza unità e
 * fermo all'ultima apertura: sembrava un conteggio di notifiche e non aveva senso.
 */
export function clearBadge() {
  if (!("clearAppBadge" in navigator)) return;
  try { navigator.clearAppBadge().catch(() => {}); } catch (e) { /* non supportato */ }
}

export function initBadge() {
  clearBadge();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") clearBadge(); });
}
