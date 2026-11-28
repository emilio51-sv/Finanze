/**
 * Testo più grande: su iPhone `font: -apple-system-body` segue la dimensione del testo scelta in
 * Impostazioni › Schermo e luminosità (17 px di base). Ne ricavo un fattore `--ts` che il CSS
 * applica ai testi dell'interfaccia; le cifre grandi restano fisse. Limitato a 1,35 perché oltre
 * le righe a due colonne non stanno più su uno schermo da 375 px. Altrove vale 1.
 */
export const BASE_BODY_PX = 17;
export const MAX_TEXT_SCALE = 1.35;

/** Fattore di scala dalla dimensione del corpo di sistema, arrotondato a due decimali. */
export function textScale(bodyPx) {
  if (!Number.isFinite(bodyPx) || bodyPx <= 0) return 1;
  return Math.round(Math.min(MAX_TEXT_SCALE, Math.max(1, bodyPx / BASE_BODY_PX)) * 100) / 100;
}

function systemBodyPx() {
  const probe = document.createElement("span");
  probe.style.cssText = "position:absolute;visibility:hidden;font:-apple-system-body";
  /* fuori da Safari la proprietà non è valida e la sonda resta alla dimensione di base */
  if (!probe.style.font) return BASE_BODY_PX;
  document.body.appendChild(probe);
  const px = parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  return px;
}

export function applyTextSize() {
  const ts = textScale(systemBodyPx());
  document.documentElement.style.setProperty("--ts", String(ts));
  document.documentElement.classList.toggle("big-text", ts >= 1.15);
}

export function initTextSize(onChange = () => {}) {
  applyTextSize();
  /* la dimensione si cambia dalle Impostazioni: la rileggo al ritorno nell'app */
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const before = document.documentElement.style.getPropertyValue("--ts");
    applyTextSize();
    if (document.documentElement.style.getPropertyValue("--ts") !== before) onChange();
  });
}
