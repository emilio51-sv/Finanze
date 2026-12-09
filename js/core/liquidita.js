/**
 * Liquidità totale: i soldi pronti da usare oggi, stimati. Modulo puro: riceve dati, non salva nulla.
 *
 * Si somma:
 *   - fondo di emergenza e Cassa risparmi (`savingsLedger`): i soldi sul conto stimati dai cicli chiusi;
 *   - il ciclo in corso: quello che dello stipendio è ancora sul conto, cioè saldo del ciclo più
 *     risparmio mensile già messo da parte. Il debito riportato non si toglie di nuovo: il ciclo in
 *     rosso l'ha già tolto dalla Cassa. Se i soldi sul conto sono stati scritti durante questo ciclo,
 *     il ciclo è già dentro quella cifra e non si conta.
 * Non si sommano (restano a parte, per trasparenza): PAC e obiettivi accantonati, soldi investiti
 * dalla Cassa. Non sono pronti da usare e il loro valore cambia.
 */

import { computeFinancials } from "./budget.js";
import { parseLocalDateString, isDateString, toLocalDateString, addDays } from "./dates.js";
import { dueDatesBetween } from "./recurring.js";

/**
 * Soldi del ciclo in corso ancora sul conto, con i movimenti veri: stipendio ed entrate extra meno le spese
 * registrate, le spese fisse arrivate alla loro data di addebito (registrate o no) e le quote di obiettivi e PAC (escono a inizio ciclo).
 * Il risparmio mensile resta dentro: è sul conto finché non lo dividi. Il debito riportato non si toglie:
 * il ciclo in rosso l'ha già tolto dalla Cassa.
 */
export const cycleCashCents = (fin) => (fin.baseIncome || 0) + (fin.extraIncomeCents || 0)
  - (fin.variableExpensesCents || 0) - (fin.fixedChargedCents ?? fin.fixedPostedCents ?? 0) - (fin.monthlyGoalsCents || 0);

/**
 * Spese fisse ancora da pagare in questo ciclo (da domani alla fine; quelle di oggi sono già tolte): quelle con un calendario noto
 * e non ancora registrate. Servono per la riga "dopo le spese previste".
 */
export function plannedChargesCents(data, fin, now) {
  const today = toLocalDateString(now);
  const from = toLocalDateString(addDays(now, -1));
  const ids = new Set((data.transactions || []).map((t) => t.id));
  let cents = 0;
  for (const r of data.recurring || []) {
    if (!r || r.active === false) continue;
    for (const d of dueDatesBetween(r, from, fin.cycle.endStr)) {
      if (d > today && !ids.has(`auto_${r.id}_${d}`)) cents += r.amountCents || 0;
    }
  }
  return cents;
}

/**
 * I soldi sul conto scritti a mano, con il loro punto di partenza nel ciclo.
 * Se sono stati scritti a ciclo iniziato, la cifra comprende già quello che del ciclo era sul conto
 * in quel momento (`cycleRefCents`): da lì in poi contano solo le spese e le entrate registrate dopo,
 * sia mentre il ciclo è in corso sia quando si chiude.
 * @returns {null|{ cents, date, at?, fundCents?, cycleStart?, cycleRefCents? }}
 */
export function anchorLiquidity(data) {
  const liq = data && data.settings && data.settings.liquidity;
  if (!liq || !isDateString(liq.date)) return liq || null;
  const before = (t) => t.date < liq.date
    || (t.date === liq.date && (!Number.isFinite(liq.at) || !Number.isFinite(t.createdAt) || t.createdAt <= liq.at));
  const past = {
    ...data,
    transactions: (data.transactions || []).filter((t) => t && before(t)),
    settings: { ...data.settings, payrollPayments: (data.settings.payrollPayments || []).filter((p) => p && p.date <= liq.date) }
  };
  const fin = computeFinancials(past, parseLocalDateString(liq.date));
  if (!(fin.baseIncome > 0) || fin.cycle.startStr > liq.date) return liq;
  const ref = cycleCashCents(fin);
  /* la cifra scritta comprende i soldi del ciclo di allora: quelli restano al ciclo, il resto va a fondo e Cassa */
  return { ...liq, cents: Math.max(0, liq.cents - Math.max(0, ref)), writtenCents: liq.cents, cycleStart: fin.cycle.startStr, cycleRefCents: ref };
}

/**
 * @param {object|null} ledger risultato di `savingsLedger`
 * @param {object} fin risultato di `computeFinancials`
 * @param {{cents:number,date:string}|null} liquidity `settings.liquidity`
 * @param {Array} goals `data.goals`
 * @returns {null|{ totalCents, parts: Array<{ key, cents }>, cycleIncluded, excluded: { goalsCents, investedCents } }}
 */
export function totalLiquidity(ledger, fin, liquidity, goals = []) {
  if (!ledger || !liquidity) return null;
  const whole = Boolean(fin && fin.cycle && liquidity.date < fin.cycle.startStr && fin.baseIncome > 0);
  /* scritti durante questo ciclo: i soldi del ciclo sono stati tolti dalla cifra (anchorLiquidity) e contano qui */
  const partial = Boolean(fin && fin.cycle && liquidity.cycleStart === fin.cycle.startStr && Number.isFinite(liquidity.cycleRefCents));
  const cycleIncluded = whole || partial;
  const cycleCents = cycleIncluded ? cycleCashCents(fin) : 0;
  /* il ciclo in corso è andato oltre tutte le entrate: il buco si copre subito, prima con la Cassa poi con il fondo,
     come farà la chiusura del ciclo */
  const gap = Math.max(0, -cycleCents);
  const fromCassaCents = Math.min(Math.max(0, ledger.cassaCents), gap);
  const fromFundCents = Math.min(Math.max(0, ledger.fundCents), gap - fromCassaCents);
  const parts = [
    { key: "fondo", cents: ledger.fundCents - fromFundCents },
    { key: "cassa", cents: ledger.cassaCents - fromCassaCents },
    ...(cycleIncluded ? [{ key: "ciclo", cents: cycleCents + fromCassaCents + fromFundCents }] : [])
  ];
  const goalsCents = (goals || []).reduce((a, g) => a + (Number.isFinite(g && g.currentCents) ? Math.max(0, g.currentCents) : 0), 0);
  return {
    totalCents: parts.reduce((a, p) => a + p.cents, 0),
    parts,
    cycleIncluded,
    cycleCents,
    cover: { fromCassaCents, fromFundCents },
    excluded: { goalsCents, investedCents: ledger.investedCents || 0 }
  };
}

/** Quote della barra (0–1) per le parti positive; le negative non hanno segmento. */
export function liquidityShares(parts) {
  const pos = parts.map((p) => Math.max(0, p.cents));
  const sum = pos.reduce((a, c) => a + c, 0);
  return pos.map((c) => (sum > 0 ? c / sum : 0));
}
