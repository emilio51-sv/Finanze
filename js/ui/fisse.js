/** Scheda "Piano": riepilogo dello stipendio, spese fisse e piani di accumulo. */
import { $, $$, escapeHtml } from "./dom.js";
import { ctx } from "./context.js";
import { ICONS, INCOME_COLOR } from "./icons.js";
import { formatValuta } from "../core/money.js";
import { computeFinancials, getMonthlyFixedCents, getSavingSplit, SAVING_LATE_DAYS } from "../core/budget.js";
import { openSheet, closeAllModals } from "./sheets.js";
import { centsToInput } from "../core/money.js";
import { parseAmountInput } from "../data/validate.js";
import { goalElement, recurringElement } from "./items.js";
import { renderLimits } from "./limits.js";
import { renderSalary } from "./menu.js";
import { renderFondo, renderCassa } from "./fondo.js";
import { renderLiquidita } from "./liquidita.js";

const CLOCK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 12V3.5A8.5 8.5 0 0 1 20.5 12z" fill="currentColor" stroke="none"/></svg>`;

function planRow(icon, color, title, sub, amount, cls = "") {
  return `<div class="item" style="--c:${color};cursor:default" role="listitem"><span class="ic">${icon}</span><span class="item-meta"><span class="item-title">${title}</span><span class="item-sub">${sub}</span></span><span class="item-amt money ${cls}">${amount}</span></div>`;
}

function renderPlanSummary() {
  const fin = computeFinancials(ctx.store.data, new Date());
  const inflow = fin.baseIncome + fin.extraIncomeCents;
  const rows = [
    planRow(ICONS.income, INCOME_COLOR, "Entrate del ciclo", fin.extraIncomeCents ? "stipendio ed entrate extra" : "stipendio", `+${formatValuta(inflow)}`, "pos"),
    fin.debitoCents ? planRow(ICONS.varie, "#8E8E93", "Debito riportato", "dal ciclo precedente", `−${formatValuta(fin.debitoCents)}`) : "",
    planRow(ICONS.auto, "#3B82F6", "Spese fisse", "quote mensili", `−${formatValuta(fin.monthlyFixedCents)}`),
    fin.monthlySavingCents ? planRow(ICONS.saving || ICONS.goal, "#10B981", "Risparmio mensile", "messo da parte a ogni stipendio", `−${formatValuta(fin.monthlySavingCents)}`) : "",
    fin.monthlyGoalsCents ? planRow(ICONS.goal, "#06B6D4", "Obiettivi e PAC", "messi da parte a inizio ciclo", `−${formatValuta(fin.monthlyGoalsCents)}`) : "",
    planRow(CLOCK, "var(--acc)", "Per le spese di ogni giorno", `diviso sui ${fin.totalDays} giorni del ciclo`, formatValuta(fin.budgetVariabilePianificato))
  ];
  const el = $("#plan-summary");
  el.innerHTML = `<div role="list" aria-label="Come si divide lo stipendio">${rows.join("")}</div>`;
}

function renderSaving() {
  const data = ctx.store.data;
  const set = data.settings.monthlySavingCents || 0;
  const s = getSavingSplit(data);
  const funded = (data.goals || []).filter((g) => g.fromSaving);
  $("#saving-amount").textContent = set ? formatValuta(set) : "Non impostato";
  $("#saving-amount").classList.toggle("is-empty", !set);
  $("#btn-open-saving").textContent = set ? "Modifica" : "Imposta";
  const parts = [];
  if (funded.length) parts.push(`Ne fanno parte: ${funded.map((g) => `${escapeHtml(g.name)} (${formatValuta(g.monthlyCents)})`).join(", ")}.`);
  if (s.exceedsCents) parts.push(`<span class="neg-txt">Gli obiettivi collegati chiedono ${formatValuta(s.exceedsCents)} in più: si accantonano ${formatValuta(s.savingCents)}.</span>`);
  else if (set && funded.length) parts.push(`Restano liberi ${formatValuta(s.freeSavingCents)}.`);
  if (!set && !funded.length && !data.settings.pendingSaving) parts.push("Imposta una cifra e la quota di ogni giorno si abbassa di conseguenza.");
  const pending = data.settings.pendingSaving;
  if (pending) parts.push(`<b>Dal prossimo ciclo: ${pending.cents ? formatValuta(pending.cents) : "nessun risparmio"}.</b>`);
  $("#saving-detail").innerHTML = parts.join(" ");
}

const savingWhen = () => document.querySelector('input[name="saving-when"]:checked').value;

function openSaving() {
  const { settings } = ctx.store.data;
  const set = settings.monthlySavingCents || 0;
  const shown = settings.pendingSaving ? settings.pendingSaving.cents : set;
  $("#saving-input").value = shown ? centsToInput(shown) : "";
  const late = computeFinancials(ctx.store.data, new Date()).daysRemaining <= SAVING_LATE_DAYS;
  document.querySelector(`input[name="saving-when"][value="${late || settings.pendingSaving ? "next" : "now"}"]`).checked = true;
  $("#saving-input").parentElement.classList.remove("is-error");
  $("#btn-delete-saving").classList.toggle("hidden", !set && !settings.pendingSaving);
  savingHint();
  openSheet($("#modal-saving"));
  setTimeout(() => $("#saving-input").focus(), 140);
}

/** Anteprima: come cambia lo spendibile del ciclo con la cifra scritta. */
function savingHint() {
  const raw = $("#saving-input").value.trim();
  const { cents, error } = raw ? parseAmountInput(raw) : { cents: 0, error: null };
  if (error) { $("#saving-hint").textContent = ""; return; }
  const data = ctx.store.data;
  if (savingWhen() === "next") {
    const cur = computeFinancials(data, new Date());
    $("#saving-hint").textContent = `Questo ciclo resta com'è (ancora ${cur.daysRemaining} ${cur.daysRemaining === 1 ? "giorno" : "giorni"}). Dal prossimo stipendio metterai da parte ${formatValuta(cents)} a ciclo.`;
    return;
  }
  const fin = computeFinancials({ ...data, settings: { ...data.settings, monthlySavingCents: cents } }, new Date());
  const perDay = fin.availableCents > 0 ? Math.floor(fin.availableCents / fin.daysRemaining) : 0;
  $("#saving-hint").textContent = `Da subito: spendibile nel ciclo ${formatValuta(fin.budgetVariabilePianificato)}; per i ${fin.daysRemaining} giorni rimasti circa ${formatValuta(perDay)} al giorno.`;
}

function saveSaving(e) {
  e.preventDefault();
  const raw = $("#saving-input").value.trim();
  const { cents, error } = raw ? parseAmountInput(raw) : { cents: 0, error: null };
  $("#saving-input").parentElement.classList.toggle("is-error", Boolean(error));
  if (error) return;
  const { store } = ctx;
  const label = cents ? formatValuta(cents) : "nessun risparmio";
  if (savingWhen() === "next" && cents !== (store.data.settings.monthlySavingCents || 0)) {
    const afterCycle = computeFinancials(store.data, new Date()).cycle.startStr;
    store.setSetting("pendingSaving", { cents, afterCycle });
    ctx.actions.showToast(`Dal prossimo ciclo: ${label}`);
  } else {
    const same = cents === (store.data.settings.monthlySavingCents || 0) && savingWhen() === "next";
    store.data.settings.pendingSaving = null;
    store.setSetting("monthlySavingCents", cents);
    ctx.actions.showToast(same ? "Risparmio mensile invariato" : cents ? `Risparmio mensile: ${label}, da subito` : "Risparmio mensile tolto");
  }
  closeAllModals();
  ctx.actions.renderAll();
}

export function renderFisseView() {
  const { store } = ctx;
  renderPlanSummary();
  renderSalary();
  renderSaving();
  renderLiquidita();
  renderCassa();
  renderFondo();
  const recList = $("#recurring-list");
  recList.innerHTML = "";
  const recs = store.data.recurring || [];
  $("#recurring-empty").classList.toggle("hidden", recs.length > 0);
  recs.forEach((r) => recList.appendChild(recurringElement(r)));
  $("#recurring-total").textContent = formatValuta(getMonthlyFixedCents(store.data));

  const list = $("#goals-list");
  list.innerHTML = "";
  const goals = store.data.goals || [];
  $("#goals-empty").classList.toggle("hidden", goals.length > 0);
  goals.forEach((g) => list.appendChild(goalElement(g)));
  $("#goals-total").textContent = formatValuta(goals.reduce((a, g) => a + (g.monthlyCents || 0), 0));
  $("#sub-limiti").classList.toggle("hidden", Boolean(store.data.settings.quickMode));
  renderLimits();
}

/** Porta in vista una sezione del Piano (spese fisse o PAC). */
export function showSub(id) {
  const el = $(`#${id}`);
  if (el) setTimeout(() => el.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
}

export function initFisse() {
  $("#btn-open-saving").addEventListener("click", openSaving);
  $("#form-saving").addEventListener("submit", saveSaving);
  $("#saving-input").addEventListener("input", savingHint);
  document.querySelectorAll('input[name="saving-when"]').forEach((r) => r.addEventListener("change", savingHint));
  $("#btn-delete-saving").addEventListener("click", () => { $("#saving-input").value = ""; $("#form-saving").requestSubmit(); });
  $$("[data-goto]").forEach((b) => b.addEventListener("click", () => {
    ctx.actions.switchTab("fisse");
    showSub(b.dataset.goto === "pac" ? "sub-pac" : "sub-fisse");
  }));
}
