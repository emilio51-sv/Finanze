/** Limiti di spesa per categoria: elenco nel Piano, foglio di modifica, avviso dopo una spesa. */
import { $, escapeHtml } from "./dom.js";
import { ctx } from "./context.js";
import { ICONS, STATE_ICONS, catColor } from "./icons.js";
import { openSheet, closeAllModals } from "./sheets.js";
import { formatValuta, centsToInput } from "../core/money.js";
import { computeFinancials, categoryBreakdown, crossedLimit, limitStatus } from "../core/budget.js";
import { parseAmountInput } from "../data/validate.js";

const spentByCategory = (data = ctx.store.data) => {
  const { rows } = categoryBreakdown(computeFinancials(data, new Date()), data.categories);
  return Object.fromEntries(rows.map((r) => [r.category.id, r.cents]));
};

export function renderLimits() {
  const { categories } = ctx.store.data;
  const spent = spentByCategory();
  $("#limits-list").innerHTML = categories.map((c) => {
    const lim = c.limitCents > 0 ? c.limitCents : null;
    const st = lim ? limitStatus(spent[c.id] || 0, lim) : null;
    const sub = lim
      ? `<span class="lim" data-s="${st}">${STATE_ICONS[st]}${formatValuta(spent[c.id] || 0)} di ${formatValuta(lim)}</span>`
      : "Nessun limite";
    return `<div class="item" role="button" tabindex="0" data-limit="${escapeHtml(c.id)}" style="--c:${catColor(c.key)}" aria-label="${escapeHtml(c.nome)}: ${lim ? `limite ${formatValuta(lim)}` : "nessun limite"}. Modifica">
      <span class="ic">${ICONS[c.key] || ICONS.varie}</span>
      <span class="item-meta"><span class="item-title">${escapeHtml(c.nome)}</span><span class="item-sub money">${sub}</span></span>
      <span class="item-amt money">${lim ? formatValuta(lim) : `<span class="muted">Imposta</span>`}</span></div>`;
  }).join("");
}

function openLimit(id) {
  const c = ctx.store.data.categories.find((x) => x.id === id);
  if (!c) return;
  $("#limit-cat-id").value = id;
  $("#modal-limit-title").textContent = `Limite per ${c.nome}`;
  $("#limit-amount").value = c.limitCents > 0 ? centsToInput(c.limitCents) : "";
  $("#limit-amount").parentElement.classList.remove("is-error");
  $("#btn-delete-limit").classList.toggle("hidden", !(c.limitCents > 0));
  $("#limit-hint").textContent = `In questo ciclo hai speso ${formatValuta(spentByCategory()[id] || 0)} in ${c.nome}.`;
  openSheet($("#modal-limit"));
  setTimeout(() => $("#limit-amount").focus(), 140);
}

function saveLimit(e) {
  e.preventDefault();
  const { store, actions } = ctx;
  const id = $("#limit-cat-id").value;
  const raw = $("#limit-amount").value.trim();
  const { cents, error } = raw ? parseAmountInput(raw) : { cents: 0, error: null };
  $("#limit-amount").parentElement.classList.toggle("is-error", Boolean(error));
  if (error) return;
  store.setCategoryLimit(id, cents);
  closeAllModals();
  actions.renderAll();
  actions.showToast(cents ? `Limite salvato: ${formatValuta(cents)} a ciclo` : "Limite tolto");
}

/**
 * Messaggio da aggiungere al toast dopo una spesa, se ha fatto attraversare l'80% o il 100%
 * del limite della sua categoria. `before` è la spesa per categoria prima del salvataggio.
 */
export function limitNotice(before, categoryId) {
  const c = ctx.store.data.categories.find((x) => x.id === categoryId);
  if (!c || !(c.limitCents > 0)) return "";
  const after = spentByCategory()[categoryId] || 0;
  const crossed = crossedLimit(before[categoryId] || 0, after, c.limitCents);
  if (crossed === 100) return `: oltre il limite di ${formatValuta(c.limitCents)}`;
  if (crossed) return `: ${Math.round((after / c.limitCents) * 100)}% del limite`;
  return "";
}

export { spentByCategory };

export function initLimits() {
  $("#limits-list").addEventListener("click", (e) => { const row = e.target.closest("[data-limit]"); if (row) openLimit(row.dataset.limit); });
  $("#form-limit").addEventListener("submit", saveLimit);
  $("#btn-delete-limit").addEventListener("click", () => { $("#limit-amount").value = ""; $("#form-limit").requestSubmit(); });
}
