/**
 * Tema (Lumen chiaro · Obsidian scuro), tinta dell'app e mascheramento degli importi.
 * Il primo tema è applicato da uno script inline nel <head>, prima del primo disegno;
 * questo modulo lo tiene allineato alle scelte successive e al tema di sistema.
 */
import { $, $$ } from "./dom.js";
import { ctx } from "./context.js";
import { EYE_ICON, EYE_OFF_ICON } from "./icons.js";

/**
 * Sfondo di ogni tinta nei due temi (barra di stato) e colore del filo d'accento nel mercurio (0–1).
 * Accento e sfondo dell'interfaccia stanno in app.css, sotto :root[data-tint].
 */
export const TINT_COLORS = {
  rosso: { light: "#D8D9DC", dark: "#060607", acc: [1, 0.16, 0.11] },
  rosa: { light: "#EAD9DF", dark: "#0A0608", acc: [1, 0.2, 0.52] },
  viola: { light: "#DFDAEA", dark: "#08060C", acc: [0.55, 0.3, 1] },
  blu: { light: "#D7DEEA", dark: "#05070B", acc: [0.2, 0.45, 1] },
  turchese: { light: "#D3E4E3", dark: "#040908", acc: [0.1, 0.75, 0.7] }
};
export const tintOf = (settings) => (TINT_COLORS[settings.tint] ? settings.tint : "rosso");
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

/** Tema effettivo per una preferenza: "auto" segue il sistema. */
export const resolveTheme = (pref, systemDark) => (pref === "dark" || (pref === "auto" && systemDark) ? "dark" : "light");

export function applyTheme() {
  const pref = ctx.store.data.settings.theme || "auto";
  const theme = resolveTheme(pref, darkQuery.matches);
  const tint = tintOf(ctx.store.data.settings);
  const root = document.documentElement;
  root.dataset.theme = theme;
  if (tint === "rosso") root.removeAttribute("data-tint"); else root.dataset.tint = tint;
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.content = TINT_COLORS[tint][theme];
  $$('input[name="cfg-theme"]').forEach((r) => { r.checked = r.value === pref; });
  $$('input[name="cfg-tint"]').forEach((r) => { r.checked = r.value === tint; });
}

function watchSystemTheme() {
  const onChange = () => { if ((ctx.store.data.settings.theme || "auto") === "auto") applyTheme(); };
  if (darkQuery.addEventListener) darkQuery.addEventListener("change", onChange);
  else darkQuery.addListener(onChange);
}

export function applyMask() {
  const on = Boolean(ctx.store.data.settings.maskAmounts);
  document.body.classList.toggle("is-masked", on);
  const btn = $("#btn-mask");
  btn.setAttribute("aria-pressed", String(on));
  btn.setAttribute("aria-label", on ? "Mostra importi" : "Nascondi importi");
  btn.innerHTML = on ? EYE_OFF_ICON : EYE_ICON;
}

export function initTheme() {
  watchSystemTheme();
  $("#btn-mask").addEventListener("click", () => {
    ctx.store.setSetting("maskAmounts", !ctx.store.data.settings.maskAmounts);
    applyMask();
  });
  $$('input[name="cfg-theme"]').forEach((r) => r.addEventListener("change", () => {
    ctx.store.setSetting("theme", r.value);
    applyTheme();
  }));
  $$('input[name="cfg-tint"]').forEach((r) => r.addEventListener("change", () => {
    ctx.store.setSetting("tint", r.value);
    applyTheme();
  }));
}
