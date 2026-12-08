/**
 * Indicatori oltre il ciclo: tasso di risparmio e fondo di emergenza in Oggi, patrimonio inserito
 * a mano una volta al mese (foglio), andamento degli ultimi cicli in Movimenti.
 * I numeri arrivano da core/kpi.js; qui solo testo, stati e grafico.
 */
import { $ } from "./dom.js";
import { ctx } from "./context.js";
import { STATE_ICONS } from "./icons.js";
import { openSheet, closeAllModals } from "./sheets.js";
import { formatValuta, centsToInput } from "../core/money.js";
import { toLocalDateString, parseLocalDateString } from "../core/dates.js";
import { parseAmountInput } from "../data/validate.js";
import {
  savingRateSummary, cycleTrend, monthlyLivingCostCents, emergencyFund, netWorthSummary, netWorthTotal, netWorthId,
  EMERGENCY_MIN_MONTHS, EMERGENCY_GOOD_MONTHS, TREND_CYCLES
} from "../core/kpi.js";

const pct = (r) => `${Math.round(r * 100)}%`;
const months = (m) => `${m.toLocaleString("it-IT", { maximumFractionDigits: 1, minimumFractionDigits: m < 10 ? 1 : 0 })} ${Math.abs(m - 1) < 0.05 ? "mese" : "mesi"}`;
const monthName = (dateStr) => parseLocalDateString(dateStr).toLocaleDateString("it-IT", { month: "short" }).replace(".", "");
/** Euro interi: il patrimonio si legge a colpo d'occhio, i centesimi non dicono nulla. */
const whole = (c) => formatValuta(Math.round(c / 100) * 100).replace(/,\d+/, "");
const signed = (c) => `${c > 0 ? "+" : c < 0 ? "−" : ""}${whole(Math.abs(c))}`;

/* ---------- Oggi: tasso di risparmio ---------- */
function renderRate(fin) {
  const r = savingRateSummary(ctx.store.data.cycleSnapshots, fin);
  const tile = $("#tile-rate"), v = $("#rate-v"), n = $("#rate-n");
  if (r.avg !== null) {
    v.textContent = pct(r.avg);
    tile.dataset.s = r.avg < 0 ? "warn" : "";
    n.innerHTML = r.avg < 0
      ? `${STATE_ICONS.warn}<span>spendi più di quanto entra</span>`
      : `media ${r.cycles === 1 ? "dell'ultimo ciclo" : `ultimi ${r.cycles} cicli`}`;
    tile.setAttribute("aria-label", `Tasso di risparmio: ${pct(r.avg)} delle entrate, media ${r.cycles === 1 ? "dell'ultimo ciclo chiuso" : `degli ultimi ${r.cycles} cicli chiusi`}`);
  } else if (r.planned !== null) {
    v.textContent = pct(r.planned);
    tile.dataset.s = "";
    n.textContent = "già da parte in questo ciclo";
    tile.setAttribute("aria-label", `Tasso di risparmio: in questo ciclo hai già messo da parte il ${pct(r.planned)} delle entrate`);
  } else {
    v.textContent = "—";
    tile.dataset.s = "";
    n.textContent = "registra lo stipendio";
    tile.setAttribute("aria-label", "Tasso di risparmio: registra lo stipendio per calcolarlo");
  }
}

/* ---------- Oggi: fondo di emergenza e patrimonio ---------- */
function renderFundAndWorth(fin) {
  const { data } = ctx.store;
  const today = toLocalDateString(new Date());
  const nw = netWorthSummary(data.netWorth, today);
  const cost = monthlyLivingCostCents(data.cycleSnapshots, fin);
  const fund = nw ? emergencyFund(nw.entry.liquidityCents, cost.cents) : null;

  const ft = $("#tile-fund"), fv = $("#fund-v"), fn = $("#fund-n");
  if (!nw) {
    fv.textContent = "—";
    ft.dataset.s = "";
    fn.textContent = "inserisci la liquidità";
    ft.setAttribute("aria-label", "Fondo di emergenza: inserisci la liquidità sui conti per calcolarlo");
  } else if (!fund) {
    fv.textContent = "—";
    ft.dataset.s = "";
    fn.textContent = "servono le spese di un mese";
    ft.setAttribute("aria-label", "Fondo di emergenza: registra lo stipendio e le spese per calcolarlo");
  } else {
    fv.textContent = months(fund.months);
    ft.dataset.s = fund.status === "low" ? "warn" : fund.status === "good" ? "ok" : "";
    const word = fund.status === "low" ? `${STATE_ICONS.warn}<span>sotto i ${EMERGENCY_MIN_MONTHS} mesi</span>`
      : fund.status === "good" ? `${STATE_ICONS.ok}<span>${EMERGENCY_GOOD_MONTHS} mesi o più</span>`
      : `<span>fra ${EMERGENCY_MIN_MONTHS} e ${EMERGENCY_GOOD_MONTHS} mesi</span>`;
    fn.innerHTML = word;
    ft.setAttribute("aria-label", `Fondo di emergenza: la liquidità copre ${months(fund.months)} di spese, ${fund.status === "low" ? `sotto i ${EMERGENCY_MIN_MONTHS} mesi` : fund.status === "good" ? `${EMERGENCY_GOOD_MONTHS} mesi o più` : `fra ${EMERGENCY_MIN_MONTHS} e ${EMERGENCY_GOOD_MONTHS} mesi`}. Un mese di spese vale ${formatValuta(cost.cents)}. Aggiorna`);
  }

  const wt = $("#tile-nw"), wv = $("#nw-v"), wn = $("#nw-n"), age = $("#nw-age");
  if (!nw) {
    wv.textContent = "—";
    wt.dataset.s = "";
    age.textContent = "";
    wn.textContent = "aggiorna una volta al mese";
    wt.setAttribute("aria-label", "Patrimonio: non ancora inserito. Inserisci");
    return;
  }
  wv.textContent = whole(nw.totalCents);
  age.textContent = nw.stale ? "" : monthName(nw.entry.date);
  wt.dataset.s = nw.stale ? "warn" : "";
  wn.innerHTML = nw.stale
    ? `${STATE_ICONS.warn}<span>da aggiornare</span>`
    : nw.changeCents !== null ? `<span>${signed(nw.changeCents)} da ${monthName(nw.prevDate)}</span>` : "<span>primo inserimento</span>";
  wt.setAttribute("aria-label", `Patrimonio netto ${formatValuta(nw.totalCents)}, aggiornato il ${parseLocalDateString(nw.entry.date).toLocaleDateString("it-IT", { day: "numeric", month: "long" })}${nw.changeCents !== null ? `, ${signed(nw.changeCents)} rispetto all'aggiornamento prima` : ""}${nw.stale ? ", da aggiornare" : ""}. Aggiorna`);
}

export function renderKpiTiles(fin) {
  renderRate(fin);
  renderFundAndWorth(fin);
}

/* ---------- foglio del patrimonio ---------- */
const FIELDS = [
  ["#nw-liquidity", "liquidityCents"], ["#nw-investments", "investmentsCents"], ["#nw-pension", "pensionCents"],
  ["#nw-other", "otherCents"], ["#nw-debt", "debtCents"]
];

function readForm() {
  const out = {};
  let bad = false;
  for (const [sel, key] of FIELDS) {
    const raw = $(sel).value.trim();
    const { cents, error } = raw ? parseAmountInput(raw, { allowZero: true }) : { cents: 0, error: null };
    $(sel).parentElement.classList.toggle("is-error", Boolean(error));
    if (error) bad = true; else out[key] = cents;
  }
  return bad ? null : out;
}

function updateHint() {
  const v = readForm();
  $("#nw-hint").textContent = v ? `Patrimonio netto: ${formatValuta(netWorthTotal(v))}` : "Controlla gli importi segnati";
}

export function openNetWorth() {
  const { data } = ctx.store;
  const today = toLocalDateString(new Date());
  const nw = netWorthSummary(data.netWorth, today);
  for (const [sel, key] of FIELDS) {
    $(sel).value = nw && nw.entry[key] ? centsToInput(nw.entry[key]) : "";
    $(sel).parentElement.classList.remove("is-error");
  }
  $("#nw-intro").textContent = nw
    ? `Ultimo aggiornamento il ${parseLocalDateString(nw.entry.date).toLocaleDateString("it-IT", { day: "numeric", month: "long" })}. Scrivi i saldi di oggi: restano solo su questo telefono.`
    : "Una volta al mese, i saldi veri dei tuoi conti. Restano solo su questo telefono.";
  updateHint();
  openSheet($("#modal-networth"));
  setTimeout(() => $("#nw-liquidity").focus(), 140);
}

function saveNetWorth(e) {
  e.preventDefault();
  const v = readForm();
  if (!v) { updateHint(); return; }
  const date = toLocalDateString(new Date());
  ctx.store.upsert("netWorth", { id: netWorthId(date), date, ...v });
  closeAllModals();
  ctx.actions.renderAll();
  ctx.actions.showToast(`Patrimonio aggiornato: ${formatValuta(netWorthTotal(v))}`);
}

/* ---------- Movimenti: andamento degli ultimi cicli ---------- */
export function renderTrend() {
  const rows = cycleTrend(ctx.store.data.cycleSnapshots, TREND_CYCLES);
  const card = $("#trend-card");
  card.classList.toggle("hidden", rows.length < 2);
  if (rows.length < 2) return;
  $("#trend-count").textContent = `ultimi ${rows.length} cicli`;
  const el = $("#trend-plot");
  const W = el.clientWidth || 340, H = 168, pt = 12, pb = 42, pr = 50;
  const max = Math.max(...rows.map((r) => Math.max(r.expensesCents, r.avgExpensesCents)), 1000) * 1.1;
  const slot = (W - pr) / rows.length, bw = Math.min(34, slot - 12);
  const Y = (v) => pt + (H - pt - pb) * (1 - v / max), base = Y(0);
  const cx = (i) => i * slot + slot / 2;
  const bars = rows.map((r, i) => {
    const h = Math.max(r.expensesCents > 0 ? 3 : 0, base - Y(r.expensesCents));
    const last = i === rows.length - 1;
    return `<rect class="bar-r${last ? " today" : ""}" x="${cx(i) - bw / 2}" y="${base - h}" width="${bw}" height="${h}" rx="4"/>
      <text class="ax${last ? " b" : ""}" x="${cx(i)}" y="${base + 15}" text-anchor="middle">${monthName(r.startDate)}</text>
      <text class="ax rate${r.rate !== null && r.rate < 0 ? " neg" : ""}" x="${cx(i)}" y="${base + 31}" text-anchor="middle">${r.rate === null ? "—" : pct(r.rate)}</text>`;
  }).join("");
  const avg = rows.map((r, i) => `${i ? "L" : "M"}${cx(i).toFixed(1)} ${Y(r.avgExpensesCents).toFixed(1)}`).join("");
  const axis = (v) => formatValuta(Math.round(v / 100) * 100).replace(/,\d+/, "");
  const top = Math.round(max / 1.1);
  el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Andamento degli ultimi ${rows.length} cicli: ${rows.map((r) => `${monthName(r.startDate)} spese ${formatValuta(r.expensesCents)}${r.rate !== null ? `, risparmio ${pct(r.rate)}` : ""}`).join("; ")}">
      <line class="grid" x1="0" x2="${W - pr + 6}" y1="${base}" y2="${base}"/>
      <line class="grid" x1="0" x2="${W - pr + 6}" y1="${Y(top)}" y2="${Y(top)}"/>
      <text class="ax" x="${W}" y="${Y(top) + 4}" text-anchor="end">${axis(top)}</text>
      <text class="ax" x="${W}" y="${base + 4}" text-anchor="end">0</text>
      ${bars}
      <path class="avg-ln" d="${avg}"/>
    </svg>`;
  const last = rows[rows.length - 1];
  const diff = last.expensesCents - last.avgExpensesCents;
  $("#trend-note").textContent = Math.abs(diff) < 1000
    ? `L'ultimo ciclo è in linea con la media: ${formatValuta(last.expensesCents)} di spese variabili.`
    : `L'ultimo ciclo ha speso ${formatValuta(Math.abs(diff))} ${diff > 0 ? "più" : "meno"} della media degli ultimi tre.`;
}

export function initKpi() {
  $("#tile-fund").addEventListener("click", openNetWorth);
  $("#tile-nw").addEventListener("click", openNetWorth);
  $("#form-networth").addEventListener("submit", saveNetWorth);
  $("#form-networth").addEventListener("input", updateHint);
}
