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
import { parseLocalDateString, isDateString } from "./dates.js";

/** Soldi del ciclo in corso ancora sul conto: saldo del ciclo (senza il debito, già tolto dalla Cassa) + risparmio mensile. */
export const cycleCashCents = (fin) => (fin.availableCents || 0) + (fin.debitoCents || 0) + (fin.monthlySavingCents || 0);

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
  if (!(fin.baseIncome > 0) || fin.cycle.startStr >= liq.date) return liq;
  return { ...liq, cycleStart: fin.cycle.startStr, cycleRefCents: cycleCashCents(fin) };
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
  /* scritti durante questo ciclo: conta solo quello che è cambiato dopo */
  const partial = Boolean(fin && fin.cycle && liquidity.cycleStart === fin.cycle.startStr && Number.isFinite(liquidity.cycleRefCents));
  const cycleIncluded = whole || partial;
  const cycleCents = whole ? cycleCashCents(fin) : partial ? cycleCashCents(fin) - liquidity.cycleRefCents : 0;
  const parts = [
    { key: "fondo", cents: ledger.fundCents },
    { key: "cassa", cents: ledger.cassaCents },
    ...(cycleIncluded ? [{ key: "ciclo", cents: cycleCents }] : [])
  ];
  const goalsCents = (goals || []).reduce((a, g) => a + (Number.isFinite(g && g.currentCents) ? Math.max(0, g.currentCents) : 0), 0);
  return {
    totalCents: Math.max(0, parts.reduce((a, p) => a + p.cents, 0)),
    parts,
    cycleIncluded,
    excluded: { goalsCents, investedCents: ledger.investedCents || 0 }
  };
}

/** Quote della barra (0–1) per le parti positive; le negative non hanno segmento. */
export function liquidityShares(parts) {
  const pos = parts.map((p) => Math.max(0, p.cents));
  const sum = pos.reduce((a, c) => a + c, 0);
  return pos.map((c) => (sum > 0 ? c / sum : 0));
}
