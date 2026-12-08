/** Foglio "Com'è andato il ciclo": si apre da solo dopo la chiusura e da Movimenti per i cicli passati. */
import { $, escapeHtml, shortDate } from "./dom.js";
import { ctx } from "./context.js";
import { openSheet, closeAllModals } from "./sheets.js";
import { formatValuta, splitAmount } from "../core/money.js";
import { parseLocalDateString } from "../core/dates.js";
import { cycleSummary, summaryToShow } from "../core/summary.js";
import { STATE_ICONS } from "./icons.js";
import { computeFinancials } from "../core/budget.js";
import { monthlyLivingCostCents, emergencyLedger } from "../core/kpi.js";

const BULB = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>`;

function big(cents) {
  const { int, dec } = splitAmount(Math.abs(cents));
  return `<span>${cents > 0 ? "+" : cents < 0 ? "−" : ""}${int}</span><span class="dec">${dec}</span><span class="cur">€</span>`;
}

function render(snap) {
  const s = cycleSummary(ctx.store.data, snap);
  const range = `${shortDate(parseLocalDateString(snap.startDate))} – ${shortDate(parseLocalDateString(snap.endDate))}`;
  const state = snap.balanceCents > 0 ? "ok" : snap.balanceCents < 0 ? "over" : "warn";
  const verdict = snap.balanceCents > 0 ? "di avanzo, già spostati nei risparmi"
    : snap.balanceCents < 0 ? "di disavanzo, riportati come debito nel ciclo successivo" : "in pari";
  const delta = (c) => {
    if (c.prevCents === null) return "";
    const d = c.cents - c.prevCents;
    if (Math.abs(d) < 100) return `<span class="delta">=</span>`;
    return `<span class="delta ${d > 0 ? "up" : "down"}">${d > 0 ? "↑ +" : "↓ −"}${formatValuta(Math.abs(d))}</span>`;
  };
  $("#summary-body").innerHTML = `
    <div class="sum-hero" data-s="${state}">
      <p class="eyebrow">${range} · ${s.days} giorni</p>
      <h3 class="big money">${big(snap.balanceCents)}</h3>
      <p>${verdict}</p>
    </div>
    <div class="kpis">
      <div class="kpi"><span class="k">Entrate</span><b class="v money">${formatValuta(snap.salaryCents + snap.otherIncomeCents)}</b></div>
      <div class="kpi"><span class="k">Spese variabili</span><b class="v money">${formatValuta(snap.expensesCents)}</b></div>
      <div class="kpi"><span class="k">Media al giorno</span><b class="v money">${formatValuta(s.dailyAvgCents)}</b></div>
    </div>
    ${s.categories.length ? `<div class="sum-cats" role="list" aria-label="Spese per categoria${s.prev ? ", rispetto al ciclo precedente" : ""}">${s.categories.slice(0, 5).map((c) => `<div class="row" role="listitem"><span>${escapeHtml(c.name)}${delta(c)}</span><b class="money">${formatValuta(c.cents)}</b></div>`).join("")}</div>` : `<p class="empty">Nessuna spesa variabile in questo ciclo.</p>`}
    ${savingLine(s.saving)}
    ${fundLine(snap)}
    <div class="tip"><span class="ic">${BULB}</span><p><b>Per il prossimo ciclo</b><br>${escapeHtml(s.tip.text)}</p></div>`;
}

function savingLine(sv) {
  if (!sv) return "";
  const icon = sv.respected ? STATE_ICONS.ok : STATE_ICONS.over;
  const text = sv.respected
    ? `Risparmio mensile rispettato: <b>${formatValuta(sv.targetCents)}</b> messi da parte.`
    : `Risparmio mensile non rispettato: dei <b>${formatValuta(sv.targetCents)}</b> ne restano <b>${formatValuta(sv.keptCents)}</b>, il resto è andato a coprire il disavanzo.`;
  return `<p class="sum-saving" data-s="${sv.respected ? "ok" : "over"}">${icon}<span>${text}</span></p>`;
}

/** Quanto del ciclo è entrato da solo nel fondo di emergenza. */
function fundLine(snap) {
  const { data } = ctx.store;
  const living = monthlyLivingCostCents(data.cycleSnapshots, computeFinancials(data, new Date())).cents;
  const l = emergencyLedger(data.settings.liquidity, data.cycleSnapshots, living, data.settings.emergencyMonths);
  const e = l && l.entries.find((x) => x.startDate === snap.startDate);
  if (!e || !e.toFundCents) return "";
  const m = (Math.round((e.fundAfterCents / living) * 10) / 10).toLocaleString("it-IT");
  const text = e.toFundCents > 0
    ? `Fondo di emergenza: <b>+${formatValuta(e.toFundCents)}</b>, ora copre ${m} mesi${e.fundAfterCents >= l.targetCents ? " ed è pieno" : ""}.`
    : `Fondo di emergenza: <b>−${formatValuta(-e.toFundCents)}</b> per coprire il ciclo in rosso, ora copre ${m} mesi.`;
  return `<p class="sum-saving" data-s="${e.toFundCents > 0 ? "ok" : "warn"}">${e.toFundCents > 0 ? STATE_ICONS.ok : STATE_ICONS.warn}<span>${text}</span></p>`;
}

export function openSummary(snap) {
  if (!snap) return;
  render(snap);
  const { store } = ctx;
  if (!store.data.settings.lastSummarySeen || store.data.settings.lastSummarySeen < snap.startDate) store.setSetting("lastSummarySeen", snap.startDate);
  openSheet($("#modal-summary"));
}

/** All'avvio o al ritorno in app: apre il riepilogo dell'ultimo ciclo chiuso, una sola volta. */
export function maybeShowSummary() {
  const snap = summaryToShow(ctx.store.data, new Date());
  if (snap) setTimeout(() => openSummary(snap), 500);
}

export function initSummary() {
  $("#btn-summary-ok").addEventListener("click", closeAllModals);
}
