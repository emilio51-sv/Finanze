/** Icone SVG e colori delle categorie (toni gioiello: bianco sopra ad almeno 4,5:1, almeno 3:1 sul fondo scuro). */
export const ICONS = {
  carburante: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 22V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v17"/><path d="M13 10h4a2 2 0 0 1 2 2v8a2 2 0 0 0 4 0V9l-3-3"/><path d="M3 22h10M7 7h2"/></svg>`,
  auto: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9C2.1 11 2 11.5 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M9 17h6"/></svg>`,
  svago: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><path d="M6 1v3M10 1v3M14 1v3"/></svg>`,
  shopping: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/></svg>`,
  abbonamenti: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>`,
  salute: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>`,
  lavoro: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>`,
  varie: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>`,
  income: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 7 7 17M17 17H7V7"/></svg>`,
  saving: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5z"/><path d="M2 9v1c0 1.1.9 2 2 2h1"/><path d="M16 11h.01"/></svg>`,
  goal: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>`
};
export const CAT_COLORS = {
  carburante: "#A46722", auto: "#236EEF", svago: "#D62D7E", shopping: "#924DF0",
  abbonamenti: "#257F93", salute: "#258463", lavoro: "#6E5FF0", varie: "#6B6E76"
};
export const catColor = (key) => CAT_COLORS[key] || CAT_COLORS.varie;
const lum = (n) => {
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
};
const DARK_L = 0.0033; /* luminanza di #0A0A0C */
/** Testo leggibile sopra un colore pieno: bianco o quasi nero, quello con il contrasto più alto. */
export function inkOn(hex) {
  const L = lum(parseInt(hex.replace("#", ""), 16));
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / (DARK_L + 0.05)) ? "#FFFFFF" : "#0A0A0C";
}
/**
 * Blocco pieno di un colore con testo sopra: se nessuno dei due testi arriva a 4,5:1,
 * il fondo si scurisce appena (passi del 4%) finché il bianco si legge.
 */
export function blockColors(hex) {
  let n = parseInt(hex.replace("#", ""), 16);
  const ink = inkOn(hex);
  if (ink === "#0A0A0C") return { bg: hex, ink };
  for (let i = 0; i < 12 && 1.05 / (lum(n) + 0.05) < 4.5; i++) {
    n = [16, 8, 0].reduce((acc, sh) => acc | (Math.round(((n >> sh) & 255) * 0.96) << sh), 0);
  }
  return { bg: `#${n.toString(16).padStart(6, "0").toUpperCase()}`, ink };
}
/** Colore delle entrate extra. */
export const INCOME_COLOR = "#258460";

export const EYE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
export const EYE_OFF_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.7 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.2 3.2M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M2 2l20 20"/></svg>`;

const stroke = (d, w = 2.2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** Icone di stato: accompagnano sempre la parola, mai solo il colore. */
export const STATE_ICONS = {
  ok: stroke('<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.7 2.7L16.2 9.5"/>'),
  warn: stroke('<path d="M12 3.8L21.5 20h-19z"/><path d="M12 10v4.2M12 17.2h.01"/>'),
  over: stroke('<path d="M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3z"/><path d="M8 12h8"/>')
};
/** Variante piena per la pillola di stato in Oggi: cerchio colorato con il simbolo in bianco. */
const badge = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor"/><g fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${d}</g></svg>`;
export const STATE_BADGES = {
  ok: badge('<path d="M7.4 12.4l3 3 6.2-6.6"/>'),
  warn: badge('<path d="M12 6.8v6.4"/><circle cx="12" cy="17" r=".4"/>'),
  over: badge('<path d="M7.5 12h9"/>')
};
export const STATE_LABELS = { ok: "In linea", warn: "Attenzione", over: "Sforato" };
export const BACKSPACE_ICON = stroke('<path d="M20 6H9l-5 6 5 6h11zM12.5 9.5l5 5M17.5 9.5l-5 5"/>', 1.9);
/** Movimento registrato in automatico da una spesa fissa. */
export const REPEAT_ICON = stroke('<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4"/>', 2.4);
