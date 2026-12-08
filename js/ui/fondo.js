/**
 * Card "Fondo di emergenza" nel Piano: quanti mesi di spese coprono i soldi sul conto, l'obiettivo
 * scelto (3–6 mesi), quanto manca e quando ci arrivi al ritmo degli ultimi cicli.
 * Gli stessi numeri che usa l'assistente (`core/kpi.js`): nessun calcolo qui.
 */
import { $ } from "./dom.js";
import { ctx } from "./context.js";
import { STATE_ICONS } from "./icons.js";
import { openSheet, closeAllModals } from "./sheets.js";
import { formatValuta } from "../core/money.js";
import { addMonthsClamped } from "../core/dates.js";
import { computeFinancials } from "../core/budget.js";
import { monthlyLivingCostCents, emergencyFund, estimateLiquidity, monthlyGrowthCents, monthsToTarget, EMERGENCY_MIN_MONTHS, EMERGENCY_GOOD_MONTHS } from "../core/kpi.js";
import { openLiquidity } from "./kpi.js";
import { showSub } from "./fisse.js";

const whole = (c) => formatValuta(Math.round(c / 100) * 100).replace(/,\d+/, "");
const num = (m) => (m < 10 ? Math.round(m * 10) / 10 : Math.round(m)).toLocaleString("it-IT");
const monthWord = (n) => (n === 1 ? "mese" : "mesi");
const monthYear = (d) => d.toLocaleDateString("it-IT", { month: "long", year: "numeric" });

/** Numeri del fondo per i dati attuali; null se mancano i soldi sul conto. */
function fundNumbers() {
  const { data } = ctx.store;
  const fin = computeFinancials(data, new Date());
  const liq = estimateLiquidity(data.settings.liquidity, data.cycleSnapshots);
  if (!liq) return null;
  const living = monthlyLivingCostCents(data.cycleSnapshots, fin);
  const target = data.settings.emergencyMonths || EMERGENCY_MIN_MONTHS;
  const fund = emergencyFund(liq.cents, living.cents, target);
  const growth = monthlyGrowthCents(data.cycleSnapshots, fin.monthlySavingCents);
  return { fin, liq, living, fund, growth, target };
}

/** Barra a segmenti: uno per ogni mese dell'obiettivo, pieno quanto ne copre il conto. */
function bar(fund) {
  const segs = Array.from({ length: fund.targetMonths }, (_, i) => Math.max(0, Math.min(1, fund.months - i)));
  const label = `${num(fund.months)} ${monthWord(fund.months)} coperti su ${fund.targetMonths}`;
  return `<div class="ef-bar" role="img" aria-label="${label}">${segs.map((p, i) => `<i style="--p:${p.toFixed(3)}"></i>`).join("")}</div>`
    + `<div class="ef-scale" aria-hidden="true">${segs.map((_, i) => `<span${i + 1 === EMERGENCY_MIN_MONTHS && segs.length > EMERGENCY_MIN_MONTHS ? " data-min" : ""}>${i + 1 === segs.length ? `${i + 1} mesi` : i + 1}</span>`).join("")}</div>`;
}

function stateChip(fund) {
  if (fund.reached) return `<span class="state" data-s="ok">${STATE_ICONS.ok}Obiettivo raggiunto</span>`;
  if (fund.status === "low") return `<span class="state" data-s="warn">${STATE_ICONS.warn}Sotto i ${EMERGENCY_MIN_MONTHS} mesi</span>`;
  return `<span class="state" data-s="ok">${STATE_ICONS.ok}Minimo raggiunto</span>`;
}

/** Quando arrivi all'obiettivo, a parole: icona e frase, mai solo colore. */
function pathLine({ fund, growth, fin }) {
  const line = (s, html) => `<p class="goal-plan ef-path" data-s="${s}">${STATE_ICONS[s]}<span>${html}</span></p>`;
  if (fund.reached) {
    return line("ok", fund.months >= EMERGENCY_GOOD_MONTHS
      ? `Hai più di ${EMERGENCY_GOOD_MONTHS} mesi da parte: di solito oltre non serve aggiungere, il resto può andare ai tuoi obiettivi.`
      : `Hai ${num(fund.months)} mesi da parte. Se vuoi più margine, puoi alzare l'obiettivo fino a ${EMERGENCY_GOOD_MONTHS} mesi.`);
  }
  const k = monthsToTarget(fund.missingCents, growth.cents);
  const where = growth.fromCycles
    ? `media ${growth.fromCycles === 1 ? "dell'ultimo ciclo" : `degli ultimi ${growth.fromCycles} cicli`}`
    : "il tuo risparmio mensile";
  if (k === null) {
    const setLink = `<button type="button" class="sv-link" data-ef-saving>${fin.monthlySavingCents ? "Rivedi il risparmio mensile" : "Imposta un risparmio mensile"}</button>`;
    return line("warn", growth.fromCycles
      ? `Negli ultimi cicli il conto non è cresciuto: con un risparmio mensile il fondo sale a ogni stipendio.${setLink}`
      : `Con un risparmio mensile il fondo sale a ogni stipendio.${setLink}`);
  }
  const when = monthYear(addMonthsClamped(new Date(), k));
  return line("ok", `Con <b class="money">+${whole(growth.cents)}</b> al mese sul conto (${where}) ci arrivi verso <b>${when}</b>.`);
}

export function renderFondo() {
  const body = $("#ef-body");
  const n = fundNumbers();
  $("#btn-open-fondo").classList.toggle("hidden", !n || !n.fund);
  if (!n) {
    body.innerHTML = `<div class="ef-empty"><p>Scrivi quanto hai sul conto: l'app calcola per quanti mesi ti basta e quanto manca all'obiettivo.</p>`
      + `<button type="button" class="btn btn-soft btn-block" data-ef-liq>Scrivi quanto hai sul conto</button></div>`;
    return;
  }
  const { fund, liq, living, fin } = n;
  if (!fund) {
    body.innerHTML = `<p class="ef-empty">Sul conto hai circa <b class="money">${whole(liq.cents)}</b>. Registra lo stipendio e le spese fisse per sapere quanti mesi copre.</p>`;
    return;
  }
  const variable = living.cents - (fin.monthlyFixedCents || 0);
  const avg = living.fromCycles ? `media ${living.fromCycles === 1 ? "dell'ultimo mese" : `degli ultimi ${living.fromCycles} mesi`}` : "budget di questo ciclo";
  body.innerHTML = `
    <div class="ef-head">
      <p class="ef-big"><span>${num(fund.months)}</span><small>${monthWord(fund.months)} di spese coperti</small></p>
      ${stateChip(fund)}
    </div>
    ${bar(fund)}
    <dl class="ef-rows">
      <div><dt>Sul conto oggi${liq.cycles ? "<small>stimato dall'app</small>" : ""}</dt><dd class="money">${whole(liq.cents)}</dd></div>
      <div><dt>Obiettivo<small>${fund.targetMonths} mesi di spese</small></dt><dd class="money">${whole(fund.targetCents)}</dd></div>
      <div class="ef-miss"><dt>${fund.reached ? "Oltre l'obiettivo" : "Manca"}</dt><dd class="money">${whole(fund.reached ? Math.max(0, liq.cents) - fund.targetCents : fund.missingCents)}</dd></div>
    </dl>
    ${pathLine(n)}
    <p class="ef-foot">Un mese tipo costa <b class="money">${whole(living.cents)}</b>: ${whole(fin.monthlyFixedCents || 0)} di spese fisse e ${whole(Math.max(0, variable))} di variabili (${avg}). Il conto si aggiorna da solo a ogni ciclo chiuso.</p>
    <button type="button" class="sv-link" data-ef-liq>Correggi i soldi sul conto</button>`;
}

/* ---------- foglio: obiettivo in mesi ---------- */
function fondoHint() {
  const n = fundNumbers();
  const sel = Number(document.querySelector('input[name="ef-months"]:checked')?.value || 3);
  if (!n || !n.fund) { $("#ef-hint").textContent = ""; return; }
  const f = emergencyFund(n.liq.cents, n.living.cents, sel);
  $("#ef-hint").textContent = f.reached
    ? `${sel} mesi di spese sono ${whole(f.targetCents)}: li hai già.`
    : `${sel} mesi di spese sono ${whole(f.targetCents)}: mancano ${whole(f.missingCents)}.`;
}

function openFondo() {
  const cur = ctx.store.data.settings.emergencyMonths || EMERGENCY_MIN_MONTHS;
  const input = document.querySelector(`input[name="ef-months"][value="${cur}"]`);
  if (input) input.checked = true;
  fondoHint();
  openSheet($("#modal-fondo"));
}

function saveFondo(e) {
  e.preventDefault();
  const months = Number(document.querySelector('input[name="ef-months"]:checked')?.value || EMERGENCY_MIN_MONTHS);
  ctx.store.setSetting("emergencyMonths", months);
  closeAllModals();
  ctx.actions.renderAll();
  ctx.actions.showToast(`Obiettivo del fondo: ${months} mesi di spese`);
}

/** Porta al fondo nel Piano (dal riquadro "I tuoi risparmi" in Oggi). */
export function goToFondo() {
  ctx.actions.switchTab("fisse");
  showSub("sub-fondo");
}

export function initFondo() {
  $("#btn-open-fondo").addEventListener("click", openFondo);
  $("#form-fondo").addEventListener("submit", saveFondo);
  document.querySelectorAll('input[name="ef-months"]').forEach((r) => r.addEventListener("change", fondoHint));
  $("#sub-fondo").addEventListener("click", (e) => {
    if (e.target.closest("[data-ef-liq]")) openLiquidity();
    else if (e.target.closest("[data-ef-saving]")) showSub("sub-risparmio");
  });
}
