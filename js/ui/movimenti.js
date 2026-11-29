/** Scheda "Movimenti": selettore ciclo, istogramma, filtri, lista raggruppata per giorno. */
import { $, shortDate } from "./dom.js";
import { drawBars } from "./charts.js";
import { ctx } from "./context.js";
import { formatValuta } from "../core/money.js";
import { parseLocalDateString } from "../core/dates.js";
import { computeFinancialsForOffset, computeTodayQuota, filterTransactions, groupByDay } from "../core/budget.js";
import { createTxElement } from "./items.js";
import { openSummary } from "./summary.js";

export function renderMovimentiView() {
  const { store, state } = ctx;
  const fin = computeFinancialsForOffset(store.data, new Date(), state.monthOffset);
  $("#label-selected-month").textContent = fin.cycle.start.toLocaleDateString("it-IT", { month: "long", year: "numeric" });
  $("#label-selected-range").textContent = `${shortDate(fin.cycle.start)} – ${shortDate(fin.cycle.end)}${state.monthOffset === 0 ? " · ciclo attuale" : ""}`;
  const snap = (store.data.cycleSnapshots || []).find((x) => x.startDate === fin.cycle.startStr) || null;
  state.summarySnap = snap;
  $("#btn-open-summary").classList.toggle("hidden", !snap);
  const now = new Date();
  const current = state.monthOffset === 0;
  drawBars({ plot: $("#mc"), value: $("#mc-v"), sub: $("#mc-s") }, fin, current ? computeTodayQuota(fin, now).quotaCents : null);
  const nTx = fin.cycleTransactions.length;
  $("#mov-sub").textContent = `${nTx} ${nTx === 1 ? "movimento" : "movimenti"} nel ciclo · uscite ${formatValuta(fin.variableExpensesCents)}${fin.fixedPostedCents ? ` · fisse automatiche ${formatValuta(fin.fixedPostedCents)}` : ""}`;
  $("#mov-sum-out").textContent = formatValuta(fin.variableExpensesCents);
  $("#mov-sum-in").textContent = formatValuta(fin.extraIncomeCents);

  const filtered = filterTransactions(fin.cycleTransactions, store.data.categories, {
    query: $("#input-search-tx").value,
    categoryId: $("#select-category-filter").value
  });

  const container = $("#all-transactions-grouped");
  container.innerHTML = "";
  $("#tx-empty-state").classList.toggle("hidden", filtered.length > 0);
  groupByDay(filtered).forEach(({ date, items, netCents }) => {
    const raw = parseLocalDateString(date).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });
    const label = raw.charAt(0).toUpperCase() + raw.slice(1);
    const head = document.createElement("p");
    head.className = "day-h";
    head.innerHTML = `<span>${label}</span><span class="money">${netCents > 0 ? "−" : netCents < 0 ? "+" : ""}${formatValuta(Math.abs(netCents))}</span>`;
    const card = document.createElement("div");
    card.className = "glass card day-card";
    items.forEach((tx) => card.appendChild(createTxElement(tx)));
    container.append(head, card);
  });
}

export function initMovimenti() {
  const { state } = ctx;
  $("#btn-open-summary").addEventListener("click", () => openSummary(state.summarySnap));
  $("#btn-month-prev").addEventListener("click", () => { state.monthOffset--; renderMovimentiView(); });
  $("#btn-month-next").addEventListener("click", () => { state.monthOffset++; renderMovimentiView(); });
  $("#input-search-tx").addEventListener("input", renderMovimentiView);
  $("#select-category-filter").addEventListener("change", renderMovimentiView);
}
