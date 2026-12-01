/**
 * Scheda "Oggi": quota del giorno con la clessidra (quota rimasta contro giornata rimasta),
 * saldo del ciclo, indicatori, spesa giornaliera, risparmi, piani, categorie, composizione, ultimi movimenti.
 */
import { $, escapeHtml, prefersReducedMotion } from "./dom.js";
import { ctx } from "./context.js";
import { ICONS, STATE_ICONS, STATE_BADGES, STATE_LABELS, catColor, blockColors } from "./icons.js";
import { formatValuta, splitAmount } from "../core/money.js";
import { renderHelpHint } from "./tour.js";
import { cumulativeSavings } from "../core/summary.js";
import { renderBackupCard } from "./backup.js";
import {
  computeFinancials, computeForecast, computeTodayQuota, dayLeft, categoryBreakdown, getRecentTransactions, limitStatus
} from "../core/budget.js";
import { createTxElement } from "./items.js";
import { drawBalance } from "./charts.js";
import { upcomingDues, isAutoPosted } from "../core/recurring.js";
import { toLocalDateString } from "../core/dates.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- cifra grande con conteggio animato ---------- */
let shownCents = null;
let numRaf = 0;
function bigHTML(cents) {
  const { negative, int, dec } = splitAmount(cents);
  return `${negative ? '<span class="neg">−</span>' : ""}<span>${int}</span><span class="dec">${dec}</span><span class="cur">€</span>`;
}
function setHeroAmount(target) {
  const el = $("#hero-num");
  cancelAnimationFrame(numRaf);
  if (shownCents === null || prefersReducedMotion() || shownCents === target) { el.innerHTML = bigHTML(target); shownCents = target; return; }
  const from = shownCents, t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 650), e = 1 - Math.pow(1 - k, 3);
    el.innerHTML = bigHTML(Math.round(from + (target - from) * e));
    if (k < 1) numRaf = requestAnimationFrame(step);
  };
  shownCents = target;
  numRaf = requestAnimationFrame(step);
}

/* ---------- hero ---------- */
let lastQuota = null;

/** Quota di oggi con i dati attuali (usata anche dall'anteprima nel foglio di inserimento). */
export function todayQuota(data = ctx.store.data, now = new Date()) {
  return computeTodayQuota(computeFinancials(data, now), now);
}

/**
 * Stato mostrato nell'hero. Il rosso è riservato al saldo del ciclo sotto zero:
 * superare la quota di un giorno (per esempio con una spesa grossa) è solo "Attenzione",
 * perché l'eccedenza è già spalmata sui giorni che restano.
 */
export const heroStatus = (q, availableCents) =>
  availableCents < 0 ? "over" : q.status === "over" ? "warn" : q.status;

function renderHero(q, fin, now) {
  const hero = $("#hero");
  const prev = lastQuota;
  lastQuota = q;
  const status = heroStatus(q, fin.availableCents);
  const overToday = q.remainingCents < 0;
  hero.dataset.s = status;
  hero.dataset.today = overToday ? "over" : "";
  $("#hero-state").innerHTML = `${STATE_BADGES[status]}<span class="state-k">Ciclo</span><span>${STATE_LABELS[status]}</span>`;

  /* cifra grande: saldo del ciclo */
  setHeroAmount(fin.availableCents);
  const days = fin.daysRemaining;
  $("#hero-sub").innerHTML = fin.availableCents < 0
    ? "Sotto zero: il disavanzo passa al prossimo ciclo"
    : `da spendere in <b>${days} ${days === 1 ? "giorno" : "giorni"}</b>, oggi incluso`;

  /* riga secondaria: quota di oggi */
  const tomorrow = q.tomorrowCents !== null ? q.tomorrowCents : null;
  const k = $("#today-k"), v = $("#today-v"), sub = $("#today-s");
  if (q.quotaCents === 0) {
    k.textContent = "Puoi spendere oggi";
    v.innerHTML = bigHTML(0);
    sub.innerHTML = `Il disponibile del ciclo è esaurito${q.spentTodayCents ? ` · spesi oggi <span class="money">${formatValuta(q.spentTodayCents)}</span>` : ""}`;
  } else if (overToday) {
    k.textContent = tomorrow !== null ? "Da domani, al giorno" : "Quota di oggi superata";
    v.innerHTML = bigHTML(tomorrow !== null ? tomorrow : -q.remainingCents);
    sub.innerHTML = `Quota di oggi superata di <b class="money">${formatValuta(-q.remainingCents)}</b>`;
  } else {
    k.textContent = "Puoi spendere oggi";
    v.innerHTML = bigHTML(q.remainingCents);
    sub.innerHTML = `di <b class="money">${formatValuta(q.quotaCents)}</b> · già spesi oggi <span class="money">${formatValuta(q.spentTodayCents)}</span>`;
  }

  const r = clamp(q.ratio, 0, 1);
  const fill = $("#hg-fill");
  fill.style.setProperty("--v", r);
  fill.classList.toggle("zero", r <= 0);
  $("#hg-money-v").textContent = `${Math.round(r * 100)}%`;
  const day = dayLeft(now);
  $("#hg-day").style.setProperty("--v", day.fraction);
  $("#hg-day-v").textContent = `${Math.round(day.fraction * 100)}%`;
  const perHour = day.hoursLeft > 0 ? Math.max(0, q.remainingCents) / day.hoursLeft : 0;
  /* verdetto di oggi: arancio con icona quando si va più veloci della giornata o la quota è finita */
  const paceWarn = q.quotaCents > 0 && day.hoursLeft > 0 && (overToday || r < day.fraction);
  hero.dataset.pace = paceWarn ? "warn" : "ok";
  $("#tile-today").dataset.pace = paceWarn ? "warn" : "ok";
  $("#hg-verdict").classList.toggle("warn", paceWarn);
  $("#hg-verdict").innerHTML = q.quotaCents === 0 ? "Nessuna quota disponibile oggi: il ciclo è in deficit"
    : overToday ? "Quota finita prima della fine della giornata"
    : day.hoursLeft <= 0 ? "Giornata conclusa"
    : `${paceWarn ? STATE_ICONS.warn : ""}${r >= day.fraction ? "Ritmo tranquillo" : "Più veloce della giornata"} · circa <b class="money">${formatValuta(Math.round(perHour))}</b> l’ora fino a mezzanotte`;
  $("#hero-live").textContent = `Saldo del ciclo ${formatValuta(fin.availableCents)}. ${overToday
    ? `Quota di oggi superata di ${formatValuta(-q.remainingCents)}${tomorrow !== null ? `, da domani ${formatValuta(tomorrow)} al giorno` : ""}`
    : `Puoi spendere oggi ${formatValuta(Math.max(0, q.remainingCents))} su ${formatValuta(q.quotaCents)}`}. Ciclo: ${STATE_LABELS[status]}.`;
  ctx.pool.set(r);

  /* goccia che sale dalla barra quando la quota cambia */
  if (prev && prev.remainingCents !== q.remainingCents && !prefersReducedMotion()) {
    fill.classList.remove("slosh"); void fill.offsetWidth; fill.classList.add("slosh");
    const tube = $("#hg-money");
    const d = document.createElement("span");
    d.className = "drip money";
    const delta = q.remainingCents - prev.remainingCents;
    d.textContent = `${delta > 0 ? "+" : ""}${formatValuta(delta)}`;
    d.style.left = `${tube.offsetLeft + tube.offsetWidth * clamp(prev.ratio, 0.08, 0.92)}px`;
    $("#hourglass").appendChild(d);
    setTimeout(() => d.remove(), 1400);
  }
}

/** Anteprima nella barra mentre si digita una spesa: il tratteggio è ciò che verrebbe consumato. */
export function previewHero(next) {
  const g = $("#hg-ghost");
  if (!next || !lastQuota || lastQuota.quotaCents <= 0) { g.classList.remove("on"); return; }
  const w0 = clamp(lastQuota.ratio, 0, 1), w1 = clamp(next.remainingCents / lastQuota.quotaCents, 0, 1);
  g.style.setProperty("--g1", w1);
  g.style.setProperty("--gw", Math.max(0, w0 - w1));
  g.classList.toggle("on", w0 - w1 > 0);
  g.classList.toggle("over", next.remainingCents < 0);
}

/** Onda sul mercurio dopo una registrazione. */
export function rippleHero(cents) {
  const q = lastQuota;
  if (!q) return;
  const r = $("#hg-money").getBoundingClientRect();
  ctx.pool.ripple(r.left + 4 + (r.width - 8) * clamp(q.ratio, 0.05, 1), r.top + r.height / 2, 4 + 10 * Math.min(1, cents / Math.max(1, q.quotaCents)));
}

/* ---------- rendering ---------- */
export function renderHome() {
  const { store } = ctx;
  const now = new Date();
  const fin = computeFinancials(store.data, now);
  const q = computeTodayQuota(fin, now);
  renderHero(q, fin, now);

  drawBalance({ plot: $("#lc"), value: $("#lc-v"), sub: $("#lc-s") }, fin);

  const ritmoEl = $("#val-ritmo-spesa");
  const ahead = fin.differenzaRitmoCents >= 0;
  ritmoEl.textContent = `${ahead ? "+" : "−"}${formatValuta(Math.abs(fin.differenzaRitmoCents))}`;
  ritmoEl.className = `tile-v v money ${ahead ? "pos-txt" : "neg-txt"}`;
  $("#tile-pace").dataset.s = ahead ? "ok" : "warn";
  $("#val-ritmo-dettaglio").textContent = ahead ? "in anticipo" : "sopra il previsto";
  const { projectedExpenses } = computeForecast(fin);
  $("#forecast-end").textContent = formatValuta(projectedExpenses);

  $("#val-sum-entrate").textContent = formatValuta(fin.baseIncome + fin.extraIncomeCents);
  $("#val-risparmi-accantonati").textContent = formatValuta(fin.risparmiCents);
  renderSaved(fin);
  const debt = $("#val-debito-precedente");
  debt.textContent = fin.debitoCents > 0 ? `−${formatValuta(fin.debitoCents)}` : formatValuta(0);
  debt.className = `money ${fin.debitoCents > 0 ? "neg-txt" : "muted"}`;
  $("#val-sum-saving").textContent = formatValuta(fin.monthlySavingCents);
  $("#row-sum-saving").classList.toggle("hidden", !fin.monthlySavingCents);
  $("#val-sum-pac").textContent = formatValuta(fin.monthlyGoalsCents);
  $("#val-sum-spendibile").textContent = formatValuta(fin.budgetVariabilePianificato);
  $("#val-sum-fisse").textContent = formatValuta(fin.monthlyFixedCents);
  $("#val-sum-variabili").textContent = formatValuta(fin.variableExpensesCents);
  $("#tile-spendibile-v").textContent = formatValuta(fin.budgetVariabilePianificato);
  $("#tile-spendibile-n").textContent = `già spesi ${formatValuta(fin.variableExpensesCents)}`;
  renderTodayTile(q);

  renderHelpHint();
  renderBackupCard();

  renderUpcoming(now);
  renderCategories(fin);
  renderRecentList(getRecentTransactions(store.data.transactions, 5));
}

/* ---------- riquadro "Oggi": quanto della quota di oggi è già speso ---------- */
function renderTodayTile(q) {
  const spent = q.spentTodayCents || 0;
  const over = q.quotaCents > 0 && q.remainingCents < 0;
  const pct = q.quotaCents > 0 ? Math.round((spent / q.quotaCents) * 100) : 0;
  const tile = $("#tile-today");
  tile.dataset.s = over ? "warn" : "";
  $("#tile-today-spent").textContent = formatValuta(spent);
  $("#tile-today-note").innerHTML = over ? `${STATE_ICONS.warn}<span>oltre la quota</span>`
    : q.quotaCents > 0 ? `spesi su ${formatValuta(q.quotaCents)}` : "spesi oggi";
  $("#tile-today-ring").style.setProperty("--p", Math.min(100, pct));
  $("#tile-today-pct").textContent = `${pct}%`;
  tile.setAttribute("aria-label", q.quotaCents > 0
    ? `Oggi: spesi ${formatValuta(spent)} su ${formatValuta(q.quotaCents)}, ${pct}%${over ? ", oltre la quota" : ""}`
    : `Oggi: spesi ${formatValuta(spent)}`);
}

/* ---------- risparmiato finora ---------- */
function renderSaved(fin) {
  const s = cumulativeSavings(ctx.store.data.cycleSnapshots, fin.cycle.startStr, fin.risparmiCents);
  $("#saved-total").textContent = formatValuta(s.totalCents);
  $("#saved-saving").textContent = formatValuta(s.savingCents);
  $("#saved-surplus").textContent = formatValuta(s.surplusCents);
  $("#saved-cycles").textContent = s.cycles ? `${s.cycles} ${s.cycles === 1 ? "ciclo" : "cicli"}` : "";
  $("#saved-split").classList.toggle("hidden", !s.cycles);
  $("#saved-empty").classList.toggle("hidden", s.cycles > 0);
}

/* ---------- addebiti automatici: oggi e domani ---------- */
function renderUpcoming(now) {
  const { data } = ctx.store;
  const todayStr = toLocalDateString(now);
  const today = data.transactions.filter((t) => isAutoPosted(t) && t.date === todayStr);
  const tomorrow = upcomingDues(data, now, 1);
  const card = $("#upcoming-card");
  card.classList.toggle("hidden", !today.length && !tomorrow.length);
  const cat = (id) => data.categories.find((c) => c.id === id) || { key: "varie" };
  const row = (name, catId, amount, sub) => `<div class="item" style="--c:${catColor(cat(catId).key)}"><span class="ic">${ICONS[cat(catId).key] || ICONS.varie}</span><span class="item-meta"><span class="item-title">${escapeHtml(name)}</span><span class="item-sub">${sub}</span></span><span class="item-amt money">−${formatValuta(amount)}</span></div>`;
  card.innerHTML = (tomorrow.length ? `<p class="eyebrow">Domani in automatico</p>${tomorrow.map(({ recurring: r }) => row(r.name, r.categoryId, r.amountCents, "spesa fissa · già accantonata")).join("")}` : "")
    + (today.length ? `<p class="eyebrow">Registrate oggi in automatico</p>${today.map((t) => row(t.note, t.categoryId, t.amountCents, "non riduce la quota di oggi")).join("")}` : "");
}

/* ---------- categorie ---------- */
export function renderCategories(fin) {
  const { store, state } = ctx;
  const section = $("#section-spese-categoria");
  if (store.data.settings.quickMode) { section.classList.add("hidden"); return; }
  section.classList.remove("hidden");
  const { rows, totalCents: total } = categoryBreakdown(fin, store.data.categories);
  const max = Math.max(1, ...rows.map((r) => r.cents));
  $("#cat-total").textContent = total ? formatValuta(total) : "";
  const blocks = total ? categoryBlocks(rows, total) : `<p class="empty"><b>Nessuna spesa in questo ciclo</b>Le categorie si riempiono man mano che registri.</p>`;
  /* dettaglio: righe con barre e limiti, aperto a richiesta */
  const visible = state.showAllCats ? rows : [];
  const more = total
    ? `<button type="button" class="cat-more" id="cat-more" aria-expanded="${state.showAllCats}">${state.showAllCats ? "Nascondi dettagli" : "Dettagli e limiti"}</button>`
    : "";
  $("#rings-scroll-list").innerHTML = blocks + visible.map(({ category: c, cents: v }) => {
    const pct = total ? Math.round((v / total) * 100) : 0;
    const lim = c.limitCents > 0 ? c.limitCents : null;
    const st = lim ? limitStatus(v, lim) : null;
    const width = lim ? Math.min(100, (v / lim) * 100) : (v / max) * 100;
    const limLine = lim
      ? `<div class="cat-sub money"><span>${st === "ok" ? `limite ${formatValuta(lim)}` : `<span class="lim" data-s="${st}">${STATE_ICONS[st]}${st === "over" ? `oltre il limite di ${formatValuta(v - lim)}` : `${Math.round((v / lim) * 100)}% del limite`}</span>`}</span><span>${v <= lim ? `restano ${formatValuta(lim - v)}` : `limite ${formatValuta(lim)}`}</span></div>`
      : "";
    const aria = lim ? `, ${Math.round((v / lim) * 100)}% del limite di ${formatValuta(lim)}` : "";
    return `<div class="cat-row ${v ? "" : "is-zero"}" ${st ? `data-s="${st}"` : ""} role="button" tabindex="0" data-cat-filter="${escapeHtml(c.id)}" style="--c:${catColor(c.key)}" aria-label="${escapeHtml(c.nome)}: ${formatValuta(v)}${aria}, apri i movimenti">
          <span class="ic">${ICONS[c.key] || ICONS.varie}</span>
          <div class="cat-main">
            <div class="cat-line"><span>${escapeHtml(c.nome)}</span>${v && !lim ? `<small>${pct}%</small>` : ""}<b class="money">${formatValuta(v)}</b></div>
            <div class="bar"><i style="width:${width}%"></i></div>${limLine}
          </div>
        </div>`;
  }).join("") + more;
}

/**
 * Mosaico: le categorie con spese come blocchi pieni, larghi in proporzione alla spesa.
 * Le prime tre hanno un blocco proprio, le altre si sommano in "Altre". Un limite in attenzione
 * o superato compare sul blocco con icona e parola, mai solo col colore.
 */
function categoryBlocks(rows, total) {
  const spent = rows.filter((r) => r.cents > 0);
  const top = spent.length > 4 ? spent.slice(0, 3) : spent;
  const rest = spent.length > 4 ? spent.slice(3) : [];
  const restCents = rest.reduce((s, r) => s + r.cents, 0);
  const block = ({ category: c, cents: v }) => {
    const { bg, ink } = blockColors(catColor(c.key));
    const lim = c.limitCents > 0 ? c.limitCents : null;
    const st = lim ? limitStatus(v, lim) : null;
    const badge = st && st !== "ok" ? `<span class="blk-lim">${STATE_ICONS[st]}${st === "over" ? "Oltre il limite" : "Vicino al limite"}</span>` : "";
    const pct = Math.round((v / total) * 100);
    return `<div class="cat-blk" role="button" tabindex="0" data-cat-filter="${escapeHtml(c.id)}" style="--c:${bg};--ci:${ink};flex:${v}" aria-label="${escapeHtml(c.nome)}: ${formatValuta(v)}, ${pct}% delle spese${st && st !== "ok" ? `, ${st === "over" ? "oltre il limite" : "vicino al limite"}` : ""}, apri i movimenti">
      <span class="ic" aria-hidden="true">${ICONS[c.key] || ICONS.varie}</span>${badge}<b>${escapeHtml(c.nome)}</b><span class="money">${formatValuta(v)}</span></div>`;
  };
  const others = rest.length
    ? `<div class="cat-blk is-rest" style="--c:${blockColors(catColor("varie")).bg};--ci:${blockColors(catColor("varie")).ink};flex:${restCents}" aria-label="Altre ${rest.length} categorie: ${formatValuta(restCents)}"><b>Altre ${rest.length}</b><span class="money">${formatValuta(restCents)}</span></div>`
    : "";
  return `<div class="cat-blocks">${top.map(block).join("")}${others}</div>`;
}

/* ---------- ultimi movimenti ---------- */
function renderRecentList(recentList) {
  const container = $("#recent-transactions-list");
  container.innerHTML = "";
  const n = ctx.store.data.transactions.length;
  $("#badge-totale-movimenti").textContent = `${n} ${n === 1 ? "totale" : "totali"}`;
  $("#recent-empty-state").classList.toggle("hidden", recentList.length > 0);
  recentList.forEach((tx) => container.appendChild(createTxElement(tx)));
}

export function initHome() {
  const { state, actions } = ctx;
  $("#rings-scroll-list").addEventListener("click", (e) => {
    if (e.target.closest("#cat-more")) {
      state.showAllCats = !state.showAllCats;
      renderCategories(computeFinancials(ctx.store.data, new Date()));
      return;
    }
    const row = e.target.closest("[data-cat-filter]");
    if (!row) return;
    $("#select-category-filter").value = row.dataset.catFilter;
    state.monthOffset = 0;
    actions.switchTab("movimenti");
  });
  $("#tile-spendibile").addEventListener("click", (e) => {
    const open = e.currentTarget.getAttribute("aria-expanded") !== "true";
    e.currentTarget.setAttribute("aria-expanded", String(open));
    $("#comp-card").classList.toggle("hidden", !open);
    if (open && !prefersReducedMotion()) $("#comp-card").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  /* la giornata scorre: aggiorno la clessidra ogni minuto mentre l'app è aperta */
  setInterval(() => { if (!document.hidden && state.activeTab === "oggi") { const n = new Date(), f = computeFinancials(ctx.store.data, n); renderHero(computeTodayQuota(f, n), f, n); } }, 60000);
  let w = window.innerWidth;
  window.addEventListener("resize", () => { if (window.innerWidth !== w) { w = window.innerWidth; actions.renderAll(); } });
}
