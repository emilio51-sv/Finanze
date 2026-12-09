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

/**
 * @param {object|null} ledger risultato di `savingsLedger`
 * @param {object} fin risultato di `computeFinancials`
 * @param {{cents:number,date:string}|null} liquidity `settings.liquidity`
 * @param {Array} goals `data.goals`
 * @returns {null|{ totalCents, parts: Array<{ key, cents }>, cycleIncluded, excluded: { goalsCents, investedCents } }}
 */
export function totalLiquidity(ledger, fin, liquidity, goals = []) {
  if (!ledger || !liquidity) return null;
  const cycleIncluded = Boolean(fin && fin.cycle && liquidity.date < fin.cycle.startStr && fin.baseIncome > 0);
  const cycleCents = cycleIncluded ? (fin.availableCents || 0) + (fin.debitoCents || 0) + (fin.monthlySavingCents || 0) : 0;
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
