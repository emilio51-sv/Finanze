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
import { monthlyLivingCostCents, emergencyFund, estimateLiquidity, monthlyGrowthCents, monthsToTarget, emergencyLedger, EMERGENCY_MIN_MONTHS, EMERGENCY_GOOD_MONTHS } from "../core/kpi.js";
import { cycleMonthLabel } from "../core/assistant.js";
import { shortDate } from "./dom.js";
import { parseLocalDateString } from "../core/dates.js";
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
  const ledger = emergencyLedger(data.settings.liquidity, data.cycleSnapshots, living.cents, target);
  /* il fondo è la parte del conto messa da parte per le emergenze, non tutto il conto */
  const fund = ledger ? emergencyFund(ledger.fundCents, living.cents, target) : null;
  const growth = monthlyGrowthCents(data.cycleSnapshots, fin.monthlySavingCents);
  return { fin, liq, living, fund, ledger, growth, target };
}

/** Barra a segmenti: uno per ogni mese dell'obiettivo, pieno quanto ne copre il conto. */
function bar(fund) {
  const segs = Array.from({ length: fund.targetMonths }, (_, i) => Math.max(0, Math.min(1, fund.months - i)));
  const label = `${num(fund.months)} ${monthWord(fund.months)} coperti su ${fund.targetMonths}`;
  return `<div class="ef-bar" role="img" aria-label="${label}">${segs.map((p, i) => `<i style="--p:${p.toFixed(3)}"></i>`).join("")}</div>`
    + `<div class="ef-scale" aria-hidden="true">${segs.map((_, i) => `<span${i + 1 === EMERGENCY_MIN_MONTHS && segs.length > EMERGENCY_MIN_MONTHS ? " data-min" : ""}>${i + 1 === segs.length ? `${i + 1} mesi` : i + 1}</span>`).join("")}</div>`;
}

function stateChip(fund) {
  if (fund.reached) return `<span class="state" data-s="ok">${STATE_ICONS.ok}Pieno</span>`;
  if (fund.status === "low") return `<span class="state" data-s="warn">${STATE_ICONS.warn}Sotto i ${EMERGENCY_MIN_MONTHS} mesi</span>`;
  return `<span class="state" data-s="ok">${STATE_ICONS.ok}Minimo raggiunto</span>`;
}

/** Quando arrivi all'obiettivo, a parole: icona e frase, mai solo colore. */
function pathLine({ fund, growth, fin }) {
  const line = (s, html) => `<p class="goal-plan ef-path" data-s="${s}">${STATE_ICONS[s]}<span>${html}</span></p>`;
  if (fund.reached) {
    return line("ok", `Il fondo è pieno: da ora i risparmi di ogni mese restano liberi sul conto. Se le spese crescono, ricomincia a riempirsi da solo.`);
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
  return line("ok", `Con <b class="money">+${whole(growth.cents)}</b> di risparmi al mese (${where}) lo riempi verso <b>${when}</b>.`);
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
  const { ledger } = n;
  const variable = living.cents - (fin.monthlyFixedCents || 0);
  const avg = living.fromCycles ? `media ${living.fromCycles === 1 ? "dell'ultimo mese" : `degli ultimi ${living.fromCycles} mesi`}` : "budget di questo ciclo";
  body.innerHTML = `
    <div class="ef-head">
      <p class="ef-big"><span>${num(fund.months)}</span><small>${monthWord(fund.months)} di spese nel fondo</small></p>
      ${stateChip(fund)}
    </div>
    ${bar(fund)}
    <dl class="ef-rows">
      <div><dt>Nel fondo</dt><dd class="money">${whole(ledger.fundCents)}</dd></div>
      <div><dt>Obiettivo<small>${fund.targetMonths} mesi di spese</small></dt><dd class="money">${whole(ledger.targetCents)}</dd></div>
      <div class="ef-miss"><dt>${fund.reached ? "Liberi sul conto, oltre il fondo" : "Manca"}</dt><dd class="money">${whole(fund.reached ? ledger.freeCents : ledger.missingCents)}</dd></div>
    </dl>
    ${pathLine(n)}
    ${feedBlock(n)}
    <p class="ef-foot">Un mese tipo costa <b class="money">${whole(living.cents)}</b>: ${whole(fin.monthlyFixedCents || 0)} di spese fisse e ${whole(Math.max(0, variable))} di variabili (${avg}). Sul conto in tutto circa <span class="money">${whole(liq.cents)}</span>${ledger.freeCents > 0 ? `, di cui <span class="money">${whole(ledger.freeCents)}</span> liberi` : ""}.</p>
    <button type="button" class="sv-link" data-ef-liq>Correggi i soldi sul conto</button>`;
}

/** Come si riempie: prossimo versamento e ultimi versamenti, uno per ciclo chiuso. */
function feedBlock({ ledger, fund, fin }) {
  const end = shortDate(parseLocalDateString(fin.cycle.endStr));
  const saving = fin.monthlySavingCents || 0;
  const next = fund.reached ? ""
    : `<p class="ef-next">Prossimo versamento alla chiusura del ciclo, verso il <b>${end}</b>: ${saving ? `<span class="money">${whole(saving)}</span> di risparmio mensile più l'avanzo` : "l'avanzo del ciclo"}.</p>`;
  const rows = ledger.entries.slice(-3).reverse().map((e) => {
    const label = cycleMonthLabel(e.startDate);
    const v = e.toFundCents;
    const amt = v > 0 ? `+${whole(v)}` : v < 0 ? `−${whole(-v)}` : "—";
    const sub = v < 0 ? "ciclo in rosso, preso dal fondo"
      : e.savedCents > v && v > 0 ? `${whole(e.savedCents - v)} rimasti liberi: fondo pieno`
      : v === 0 && e.savedCents > 0 ? "fondo già pieno, risparmi liberi"
      : v === 0 ? "nessun risparmio nel ciclo" : "risparmio mensile e avanzo";
    return `<li><span>${label[0].toUpperCase() + label.slice(1)}<small>${sub}</small></span><b class="money${v > 0 ? " pos" : ""}">${amt}</b></li>`;
  });
  return `<div class="ef-feed">
      <h3>Come si riempie</h3>
      <p>A ogni stipendio, quello che hai risparmiato nel ciclo appena chiuso entra qui da solo, finché il fondo è pieno. Poi i risparmi restano liberi sul conto.</p>
      ${next}
      ${rows.length ? `<ul aria-label="Ultimi versamenti nel fondo">${rows.join("")}</ul>` : ""}
    </div>`;
}

/* ---------- foglio: obiettivo in mesi ---------- */
function fondoHint() {
  const n = fundNumbers();
  const sel = Number(document.querySelector('input[name="ef-months"]:checked')?.value || 3);
  if (!n || !n.fund) { $("#ef-hint").textContent = ""; return; }
  const l = emergencyLedger(ctx.store.data.settings.liquidity, ctx.store.data.cycleSnapshots, n.living.cents, sel);
  const f = { reached: l.full, targetCents: l.targetCents, missingCents: l.missingCents };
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
