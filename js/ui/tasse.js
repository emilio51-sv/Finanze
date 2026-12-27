/**
 * Tasse da pagare: scheda nel Piano, avviso in Oggi e i due fogli (tassa e pagamento).
 * I conti stanno in `core/taxes.js` e `data/store.js`: qui si mostrano e basta.
 */
import { $, $$, escapeHtml, shortDate } from "./dom.js";
import { ctx } from "./context.js";
import { STATE_ICONS } from "./icons.js";
import { openSheet, closeAllModals } from "./sheets.js";
import { confirmAction } from "./native.js";
import { formatValuta, centsToInput } from "../core/money.js";
import { isDateString, parseLocalDateString } from "../core/dates.js";
import { computeFinancials } from "../core/budget.js";
import { savingsLedger } from "../core/cassa.js";
import { anchorLiquidity, totalLiquidity } from "../core/liquidita.js";
import {
  openTaxes, paidTaxes, taxPlan, taxDue, taxSavedCents, taxReserveCents, paymentSplit, withCurrentQuota, closedContributions, payDateRange
} from "../core/taxes.js";
import { parseAmountInput } from "../data/validate.js";

export const TAX_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14v18l-2.3-1.5L14.3 21 12 19.5 9.7 21l-2.4-1.5L5 21z"/><path d="M9 8h6M9 12h6"/></svg>`;
const TAX_COLOR = "#8C6A1C";
/** Quante tasse pagate mostrare. */
const PAID_SHOWN = 6;

const today = () => ctx.store.now();
/** "16 giu", con l'anno se non è quello in corso. */
function dueLabel(dateStr) {
  const d = parseLocalDateString(dateStr);
  return d.getFullYear() === today().getFullYear() ? shortDate(d) : d.toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
}

function dueText({ days }) {
  if (days < -1) return `Scaduta da ${-days} giorni`;
  if (days === -1) return "Scaduta ieri";
  if (days === 0) return "Scade oggi";
  if (days === 1) return "Scade domani";
  return `Scade tra ${days} giorni`;
}
const statusLine = (s, text) => `<p class="goal-plan" data-s="${s}">${STATE_ICONS[s]}<span>${text}</span></p>`;
const amountHTML = (t) => `<span class="item-amt money">${formatValuta(t.amountCents)}${t.estimated ? "<small>stimata</small>" : ""}</span>`;
const salariesText = (n) => (n === 1 ? "questo stipendio" : `${n} stipendi`);

/* ================= SCHEDA NEL PIANO ================= */
function taxRow(t) {
  const { settings } = ctx.store.data;
  const due = taxDue(t, today());
  const plan = taxPlan(t, settings, today());
  const covered = plan.savedCents > 0 && plan.missingCents === 0;
  const pct = Math.min(100, Math.floor((plan.savedCents / t.amountCents) * 100));
  const saving = plan.savedCents || t.setAside
    ? `<div class="bar"><i style="width:${pct}%"></i></div><div class="goal-foot money"><span>${formatValuta(plan.savedCents)} da parte</span><span>${covered ? "coperta" : plan.quotaCents ? `${formatValuta(plan.quotaCents)} in questo ciclo` : `mancano ${formatValuta(plan.missingCents)}`}</span></div>`
    : "";
  const line = due.status !== "ok" ? statusLine(due.status, dueText(due)) : covered ? statusLine("ok", "Soldi già da parte") : "<span></span>";
  return `<div class="tax" role="listitem">
    <button type="button" class="item tax-main" data-tax="${escapeHtml(t.id)}">
      <span class="ic" style="--c:${TAX_COLOR}">${TAX_ICON}</span>
      <span class="item-meta"><span class="item-title">${escapeHtml(t.name)}</span><span class="item-sub">scadenza ${dueLabel(t.dueDate)}${t.note ? ` · ${escapeHtml(t.note)}` : ""}</span></span>
      ${amountHTML(t)}<span class="sr-only">, modifica</span>
    </button>
    ${saving}
    <div class="tax-foot">${line}<button type="button" class="btn btn-soft tax-pay" data-pay="${escapeHtml(t.id)}" aria-label="Segna ${escapeHtml(t.name)} come pagata">Pagata</button></div>
  </div>`;
}

function paidRow(t, min) {
  const undo = t.paid.date >= min ? `<button type="button" class="cs-undo" data-unpay="${escapeHtml(t.id)}" aria-label="Annulla il pagamento di ${escapeHtml(t.name)}">Annulla</button>` : "";
  return `<li><span>${escapeHtml(t.name)}<small>pagata il ${dueLabel(t.paid.date)}</small>${undo}</span><b class="money">${formatValuta(t.paid.amountCents)}</b></li>`;
}

export function renderTasse() {
  const { data } = ctx.store;
  const open = openTaxes(data.taxes);
  const paid = paidTaxes(data.taxes).slice(0, PAID_SHOWN);
  const { min } = payDateRange(data.settings, today());
  const sum = open.reduce((a, t) => a + t.amountCents, 0);
  const reserve = taxReserveCents(data.taxes);
  $("#taxes-empty").classList.toggle("hidden", open.length > 0);
  $("#taxes-empty").innerHTML = paid.length
    ? "<b>Tutto pagato</b>Quando arriva una nuova tassa, segnala qui con la sua scadenza."
    : "<b>Nessuna tassa da pagare</b>Segna importo e scadenza: te lo ricordo in Oggi due settimane prima.";
  $("#taxes-total").innerHTML = open.length
    ? `<p class="tax-big money">${formatValuta(sum)}</p><p class="tax-sum">da pagare, la prima entro il ${dueLabel(open[0].dueDate)}${reserve ? `. <span class="money">${formatValuta(reserve)}</span> già da parte` : ""}</p>`
    : "";
  $("#taxes-list").innerHTML = open.map(taxRow).join("");
  const box = $("#taxes-paid");
  box.classList.toggle("hidden", !paid.length);
  $("#taxes-paid-list").innerHTML = paid.map((t) => paidRow(t, min)).join("");
}

/* ================= AVVISO IN OGGI ================= */
export function renderTaxAlert() {
  const near = openTaxes(ctx.store.data.taxes).map((t) => ({ t, due: taxDue(t, today()) })).filter(({ due }) => due.status !== "ok");
  const card = $("#tax-card");
  card.classList.toggle("hidden", !near.length);
  card.innerHTML = near.length
    ? `<div class="card-h"><h2>Tasse in scadenza</h2><button type="button" class="link-btn" data-tax-all>Tutte</button></div>`
      + near.map(({ t, due }) => `<div class="tax"><button type="button" class="item tax-main" data-pay="${escapeHtml(t.id)}"><span class="ic" style="--c:${TAX_COLOR}">${TAX_ICON}</span>`
        + `<span class="item-meta"><span class="item-title">${escapeHtml(t.name)}</span>${statusLine(due.status, dueText(due))}</span>${amountHTML(t)}<span class="sr-only">, segna come pagata</span></button></div>`).join("")
    : "";
}

/* ================= FOGLIO: TASSA ================= */
let editing = null;

/** Tassa come è scritta nel foglio; null se manca qualcosa. */
function readForm() {
  const name = $("#tax-name").value.trim();
  const { cents, error } = parseAmountInput($("#tax-amount").value);
  const dueDate = $("#tax-date").value;
  return {
    name, error, okDate: isDateString(dueDate),
    tax: { name: name.slice(0, 40), amountCents: cents, dueDate, note: $("#tax-note").value.trim().slice(0, 120), estimated: $("#tax-estimated").checked, setAside: $("#tax-aside").checked }
  };
}

/** Anteprima della quota e di quanto resta da spendere nel ciclo. */
function taxHint() {
  const { store } = ctx;
  const hint = $("#tax-hint");
  const { tax, error, okDate } = readForm();
  hint.dataset.s = "";
  if (error || !okDate) { hint.textContent = tax.setAside ? "Scrivi importo e scadenza per vedere quanto mettere da parte." : ""; return; }
  const next = withCurrentQuota({ contributions: [], paid: null, ...editing, ...tax, id: editing ? editing.id : "new" }, store.data.settings, today());
  const plan = taxPlan(next, store.data.settings, today());
  if (!tax.setAside) {
    hint.textContent = plan.savedCents ? `Restano da parte ${formatValuta(plan.savedCents)} dei cicli passati.` : "Quello che puoi spendere non cambia fino al pagamento.";
    return;
  }
  if (!plan.quotaCents) {
    hint.textContent = plan.missingCents ? "Inizio a mettere da parte dal prossimo stipendio che registri." : "Hai già da parte tutto quello che serve.";
    return;
  }
  const taxes = [...store.data.taxes.filter((t) => t.id !== next.id), next];
  const fin = computeFinancials({ ...store.data, taxes }, today());
  const spread = plan.salaries === 1 ? `${formatValuta(plan.quotaCents)} tutti da questo stipendio` : `${formatValuta(plan.quotaCents)} a ciclo per ${salariesText(plan.salaries)}`;
  hint.textContent = `${spread}. ${fin.availableCents < 0
    ? `Attenzione: in questo ciclo andresti sotto di ${formatValuta(-fin.availableCents)}.`
    : `In questo ciclo ti restano ${formatValuta(fin.availableCents)} da spendere.`}`;
  if (fin.availableCents < 0) hint.dataset.s = "warn";
}

function openTax(tax = null) {
  editing = tax;
  $$("#form-tax .field").forEach((f) => f.classList.remove("is-error"));
  $("#modal-tax-title").textContent = tax ? "Modifica tassa" : "Nuova tassa";
  $("#tax-name").value = tax ? tax.name : "";
  $("#tax-amount").value = tax ? centsToInput(tax.amountCents) : "";
  $("#tax-date").value = tax ? tax.dueDate : "";
  $("#tax-note").value = tax ? tax.note : "";
  $("#tax-estimated").checked = Boolean(tax && tax.estimated);
  $("#tax-aside").checked = Boolean(tax && tax.setAside);
  $("#tax-error").textContent = "";
  $("#btn-delete-tax").classList.toggle("hidden", !tax);
  taxHint();
  openSheet($("#modal-tax"));
  if (!tax) setTimeout(() => $("#tax-name").focus(), 140);
}

function submitTax(e) {
  e.preventDefault();
  const { name, error, okDate, tax } = readForm();
  $("#tax-name").parentElement.classList.toggle("is-error", !name);
  $("#tax-amount").parentElement.classList.toggle("is-error", Boolean(error));
  $("#tax-date").parentElement.classList.toggle("is-error", !okDate);
  $("#tax-error").textContent = !name ? "Scrivi il nome della tassa" : error || (!okDate ? "Scegli la data di scadenza" : "");
  if (!name || error || !okDate) return;
  const { store, actions } = ctx;
  store.saveTax({ ...tax, id: editing ? editing.id : `tax_${Date.now()}` });
  closeAllModals();
  actions.renderAll();
  actions.showToast(editing ? "Tassa aggiornata" : `${tax.name}: segnata per il ${dueLabel(tax.dueDate)}`);
}

async function deleteTax() {
  const { store, actions } = ctx;
  const tax = editing;
  if (!tax) return;
  const closed = closedContributions(tax, store.data.settings, today()).reduce((a, c) => a + c.cents, 0);
  const current = taxSavedCents(tax) - closed;
  const text = [
    closed ? `${formatValuta(closed)} messi da parte passano nella Cassa risparmi.` : "",
    current ? `${formatValuta(current)} di questo ciclo tornano da spendere.` : ""
  ].filter(Boolean).join(" ");
  if (!await confirmAction({ title: "Eliminare questa tassa?", text, action: "Elimina tassa" })) return;
  const before = store.removeTax(tax.id);
  closeAllModals();
  actions.renderAll();
  if (before) actions.showToast("Tassa eliminata", () => { store.restoreTax(before); actions.renderAll(); });
}

/* ================= FOGLIO: PAGAMENTO ================= */
let paying = null;

/** Soldi nella Cassa adesso; null se la persona non ha scritto quanto ha sul conto. */
function cassaCents() {
  const { data } = ctx.store;
  const anchor = anchorLiquidity(data);
  const ledger = savingsLedger(anchor, data.cycleSnapshots, data.savingsMoves);
  const t = totalLiquidity(ledger, computeFinancials(data, today()), anchor, data.goals, taxReserveCents(data.taxes));
  return t ? Math.max(0, t.parts.find((p) => p.key === "cassa").cents) : null;
}

const paySource = () => document.querySelector('input[name="pay-source"]:checked').value;

/** Aggiorna il foglio e dice da dove escono i soldi. @returns {object|null} il pagamento, se è valido */
function payHint() {
  const { store } = ctx;
  const amount = parseAmountInput($("#pay-amount").value);
  const date = $("#pay-date").value;
  const range = payDateRange(store.data.settings, today());
  const okDate = isDateString(date) && date >= range.min && date <= range.max;
  const hint = $("#pay-hint");
  const save = $("#btn-save-pay");
  hint.dataset.s = "";
  $("#pay-amount").parentElement.classList.toggle("is-error", Boolean(amount.error));
  $("#pay-date").parentElement.classList.toggle("is-error", !okDate);
  save.disabled = Boolean(amount.error) || !okDate;
  if (amount.error) { hint.textContent = amount.error; return null; }
  if (!okDate) { hint.textContent = `Scegli una data dal ${dueLabel(range.min)} a oggi.`; return null; }
  const s = paymentSplit(paying, amount.cents);
  $("#pay-source-box").classList.toggle("hidden", !s.restCents);
  const parts = [];
  if (s.fromSavedCents) parts.push(`${formatValuta(s.fromSavedCents)} dai soldi messi da parte.`);
  if (s.surplusCents) parts.push(`I ${formatValuta(s.surplusCents)} in più passano nella Cassa risparmi.`);
  if (s.restCents && paySource() === "cassa") {
    const have = cassaCents();
    if (have === null || have < s.restCents) {
      hint.dataset.s = "warn";
      hint.textContent = have === null ? "Per usare la Cassa scrivi prima in Patrimonio quanto hai sul conto." : `Nella Cassa ci sono ${formatValuta(have)}: non bastano.`;
      save.disabled = true;
      return null;
    }
    parts.push(`${formatValuta(s.restCents)} dalla Cassa: ne restano ${formatValuta(have - s.restCents)}.`);
  } else if (s.restCents) {
    const left = computeFinancials(store.data, today()).availableCents - s.restCents;
    parts.push(`${formatValuta(s.restCents)} dal budget del ciclo: ${left < 0 ? `andresti sotto di ${formatValuta(-left)}.` : `ti restano ${formatValuta(left)}.`}`);
    if (left < 0) hint.dataset.s = "warn";
  }
  hint.textContent = parts.join(" ");
  return { amountCents: amount.cents, date, source: paySource() };
}

function openPay(id) {
  const tax = ctx.store.findTax(id);
  if (!tax) return;
  paying = tax;
  const range = payDateRange(ctx.store.data.settings, today());
  $("#modal-pay-title").textContent = tax.name;
  $("#pay-amount").value = centsToInput(tax.amountCents);
  $("#pay-date").min = range.min;
  $("#pay-date").max = range.max;
  $("#pay-date").value = range.max;
  document.querySelector('input[name="pay-source"][value="ciclo"]').checked = true;
  payHint();
  openSheet($("#modal-pay"));
}

function submitPay(e) {
  e.preventDefault();
  const p = payHint();
  if (!p) return;
  const { store, actions } = ctx;
  const { id, name } = paying;
  store.payTax(id, p);
  closeAllModals();
  actions.renderAll();
  actions.showToast(`${name}: pagata`, () => unpay(id));
}

function unpay(id) {
  ctx.store.undoTaxPayment(id);
  ctx.actions.renderAll();
}

export function initTasse() {
  $("#btn-open-tax-modal").addEventListener("click", () => openTax());
  $("#sub-tasse").addEventListener("click", (e) => {
    const el = e.target.closest("[data-pay], [data-tax], [data-unpay]");
    if (!el) return;
    if (el.dataset.pay) openPay(el.dataset.pay);
    else if (el.dataset.tax) openTax(ctx.store.findTax(el.dataset.tax));
    else { unpay(el.dataset.unpay); ctx.actions.showToast("Pagamento annullato"); }
  });
  $("#tax-card").addEventListener("click", (e) => {
    const pay = e.target.closest("[data-pay]");
    if (pay) openPay(pay.dataset.pay);
    else if (e.target.closest("[data-tax-all]")) ctx.actions.showTasse();
  });
  $("#form-tax").addEventListener("submit", submitTax);
  ["#tax-amount", "#tax-date", "#tax-aside"].forEach((s) => { $(s).addEventListener("input", taxHint); $(s).addEventListener("change", taxHint); });
  $("#btn-delete-tax").addEventListener("click", deleteTax);
  $("#form-pay").addEventListener("submit", submitPay);
  ["#pay-amount", "#pay-date"].forEach((s) => $(s).addEventListener("input", payHint));
  $$('input[name="pay-source"]').forEach((r) => r.addEventListener("change", payHint));
}
