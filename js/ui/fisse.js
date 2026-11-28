/** Scheda "Piano": riepilogo dello stipendio, spese fisse e piani di accumulo. */
import { $, $$ } from "./dom.js";
import { ctx } from "./context.js";
import { ICONS, INCOME_COLOR } from "./icons.js";
import { formatValuta } from "../core/money.js";
import { computeFinancials, getMonthlyFixedCents, getMonthlyPacCents } from "../core/budget.js";
import { goalElement, recurringElement } from "./items.js";
import { renderLimits } from "./limits.js";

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
    planRow(ICONS.goal, "#06B6D4", "PAC e obiettivi", "messi da parte a inizio ciclo", `−${formatValuta(fin.monthlyPacCents)}`),
    planRow(ICONS.auto, "#3B82F6", "Spese fisse", "quote mensili", `−${formatValuta(fin.monthlyFixedCents)}`),
    planRow(CLOCK, "var(--acc)", "Per le spese di ogni giorno", `diviso sui ${fin.totalDays} giorni del ciclo`, formatValuta(fin.budgetVariabilePianificato))
  ];
  const el = $("#plan-summary");
  el.setAttribute("role", "list");
  el.setAttribute("aria-label", "Come si divide lo stipendio");
  el.innerHTML = rows.join("");
}

export function renderFisseView() {
  const { store } = ctx;
  renderPlanSummary();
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
  $("#goals-total").textContent = formatValuta(getMonthlyPacCents(store.data));
  $("#sub-limiti").classList.toggle("hidden", Boolean(store.data.settings.quickMode));
  renderLimits();
}

/** Porta in vista una sezione del Piano (spese fisse o PAC). */
export function showSub(id) {
  const el = $(`#${id}`);
  if (el) setTimeout(() => el.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
}

export function initFisse() {
  $$("[data-goto]").forEach((b) => b.addEventListener("click", () => {
    ctx.actions.switchTab("fisse");
    showSub(b.dataset.goto === "pac" ? "sub-pac" : "sub-fisse");
  }));
}
