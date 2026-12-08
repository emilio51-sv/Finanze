/**
 * Riquadro "Spesa prevista a fine ciclo" e foglio "Come è calcolata".
 * I numeri arrivano da core/forecast.js; qui solo la presentazione.
 * Le stime sono mostrate in euro interi: i centesimi darebbero una precisione che non c'è.
 */
import { $, escapeHtml } from "./dom.js";
import { ctx } from "./context.js";
import { openSheet } from "./sheets.js";
import { formatValuta } from "../core/money.js";
import { parseLocalDateString } from "../core/dates.js";

const eur = (c) => formatValuta(Math.round(c / 100) * 100).replace(/,\d+/, "");
const pct = (v, max) => `${Math.max(0, Math.min(100, (v / max) * 100)).toFixed(1)}%`;
const CHIP = { ok: "In linea", warn: "Al limite", over: "Oltre lo spendibile" };

let last = null;

/** @param fin computeFinancials · @param fc computeForecast */
export function renderForecast(fin, fc) {
  last = { fin, fc };
  const tile = $("#tile-forecast");
  tile.dataset.s = fc.status;
  $("#fc-chip-t").textContent = CHIP[fc.status];
  $("#fc-v").textContent = `≈ ${eur(fc.projectedExpenses)}`;

  const budget = fc.budgetCents;
  const margin = budget - fc.projectedExpenses;
  const range = fc.highCents - fc.lowCents >= 100 ? `tra ${eur(fc.lowCents)} e ${eur(fc.highCents)} · ` : "";
  $("#fc-n").innerHTML = budget > 0
    ? `${range}${margin >= 0 ? `margine <b class="pos-txt">${eur(margin)}</b>` : `<b class="neg-txt">${eur(-margin)} oltre</b>`} sui ${eur(budget)} spendibili`
    : `${range}nessuno spendibile in questo ciclo`;

  /* barra: speso, forchetta, stima e spendibile sulla stessa scala */
  const max = Math.max(budget, fc.highCents, 1) * 1.04;
  const spent = fin.variableExpensesCents;
  $("#fc-sp").style.width = pct(spent, max);
  $("#fc-rg").style.left = pct(fc.lowCents, max);
  $("#fc-rg").style.width = pct(fc.highCents - fc.lowCents, max);
  $("#fc-pt").style.left = pct(fc.projectedExpenses, max);
  $("#fc-lim").style.left = pct(budget, max);
  $("#fc-lim").hidden = !(budget > 0);
  $("#fc-bar").setAttribute("aria-label",
    `Spesi ${formatValuta(spent)}. Previsti circa ${eur(fc.projectedExpenses)}, tra ${eur(fc.lowCents)} e ${eur(fc.highCents)}. Spendibile ${formatValuta(budget)}.`);
  $("#fc-l-spent").textContent = `spesi ${eur(spent)}`;
  $("#fc-l-budget").textContent = `spendibile ${eur(budget)}`;
}

function sheetHTML({ fin, fc }) {
  const days = fc.completedDays;
  const confidence = fc.confidence === "solid"
    ? `Stima affidabile: ${days} giorni di questo ciclo e ${fc.historyCycles} cicli precedenti.`
    : fc.historyCycles
      ? `Stima indicativa: ${days < 5 ? `solo ${days === 1 ? "1 giorno chiuso" : `${days} giorni chiusi`} in questo ciclo` : "un solo ciclo precedente da confrontare"}. Diventa più precisa con i giorni.`
      : `Stima indicativa: non ci sono ancora cicli passati con spese, quindi il riferimento è il tuo piano (spendibile ÷ giorni del ciclo).`;
  const prior = fc.prior === "history"
    ? `abituale ${eur(fc.priorRateCents)} negli ultimi ${fc.historyCycles === 1 ? "ciclo" : `${fc.historyCycles} cicli`}`
    : `da piano ${eur(fc.priorRateCents)}`;
  const ahead = fc.projectedExpenses - fin.variableExpensesCents;
  const cats = ctx.store.data.categories;
  const oneOff = fc.oneOffs.length
    ? fc.oneOffs.map((t) => {
      const name = t.note || cats.find((c) => c.id === t.categoryId)?.nome || "Spesa";
      const d = parseLocalDateString(t.date).toLocaleDateString("it-IT", { day: "numeric", month: "short" });
      return `${escapeHtml(name)} ${eur(t.amountCents)} (${d})`;
    }).join(", ")
    : "";
  return `
    <p class="fc-conf">${confidence}</p>
    <div class="fc-eq money">
      <span>Già spesi</span><b>${formatValuta(fin.variableExpensesCents)}</b>
      <span>Resto di oggi e prossimi ${fc.daysAfterToday} giorni<em>circa ${eur(fc.rateCents)} al giorno: il ritmo di questo ciclo (${days ? eur(fc.rateNowCents) : "ancora nessun giorno chiuso"}) pesato con quello ${prior}</em></span><b>+ ${eur(ahead)}</b>
      ${oneOff ? `<span>Spese una tantum<em>${oneOff}: già incluse, non si ripetono</em></span><b class="muted">0 €</b>` : ""}
      <hr>
      <span class="tot">Previsione</span><b class="tot">≈ ${eur(fc.projectedExpenses)}</b>
      <span>Forchetta</span><b>${eur(fc.lowCents)} – ${eur(fc.highCents)}</b>
    </div>
    <p class="fc-foot-note">Una spesa conta come una tantum quando è molto più alta del solito (da ${eur(fc.thresholdCents)} in su, circa sei giorni di spesa abituale). Spese fisse e risparmi sono già tolti dallo spendibile e non entrano nella stima.</p>`;
}

export function initForecast() {
  $("#btn-fc-how").addEventListener("click", () => {
    if (!last) return;
    $("#forecast-body").innerHTML = sheetHTML(last);
    openSheet($("#modal-forecast"));
  });
}
