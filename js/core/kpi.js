/**
 * Indicatori oltre il ciclo, detti a parole nella card "I tuoi risparmi": che parte di quello che
 * guadagni metti da parte e per quanti mesi i soldi sul conto coprono le spese.
 * Modulo puro: riceve dati e date, non salva nulla.
 *
 * Tasso di risparmio di un ciclo chiuso = (accantonato a inizio ciclo + saldo a fine ciclo) ÷ entrate.
 * Il saldo può essere negativo: un ciclo in rosso riduce quanto è stato davvero messo da parte.
 * Mesi coperti = soldi sul conto ÷ (spese fisse mensili + media delle spese variabili).
 */
import { movesAfter, closedFrom } from "./cassa.js";
/** Cicli chiusi usati per le medie. */
export const AVG_CYCLES = 3;
/** Riferimento comune per il fondo di emergenza, in mesi di spese. */
export const EMERGENCY_MIN_MONTHS = 3;
export const EMERGENCY_GOOD_MONTHS = 6;
/** Obiettivi che si possono scegliere per il fondo, in mesi di spese. */
export const EMERGENCY_TARGETS = [3, 4, 5, 6];
const sortedClosed = (snapshots) =>
  [...(snapshots || [])].filter((s) => s && s.endDate).sort((a, b) => a.startDate.localeCompare(b.startDate));

/** Entrate, accantonato e tasso di un ciclo chiuso; null se il ciclo non aveva entrate. */
export function cycleSavingRate(snap) {
  const incomeCents = (snap.salaryCents || 0) + (snap.otherIncomeCents || 0);
  if (!(incomeCents > 0)) return null;
  const savedCents = (snap.monthlyPacCents || 0) + (snap.balanceCents || 0);
  return { incomeCents, savedCents, rate: savedCents / incomeCents };
}

/**
 * Tasso di risparmio da mostrare in Oggi.
 * `avg`: media pesata sulle entrate degli ultimi cicli chiusi (null se non ce ne sono).
 * `planned`: quanto del ciclo in corso è già stato messo da parte a inizio ciclo.
 */
export function savingRateSummary(snapshots, fin, n = AVG_CYCLES) {
  const last = sortedClosed(snapshots).map(cycleSavingRate).filter(Boolean).slice(-n);
  const income = last.reduce((a, r) => a + r.incomeCents, 0);
  const saved = last.reduce((a, r) => a + r.savedCents, 0);
  const inflow = (fin.baseIncome || 0) + (fin.extraIncomeCents || 0);
  return {
    avg: income > 0 ? saved / income : null,
    cycles: last.length,
    planned: inflow > 0 ? (fin.monthlyPacCents || 0) / inflow : null
  };
}

/**
 * Spesa di un mese tipo: spese fisse mensili più la media delle variabili degli ultimi cicli chiusi.
 * Senza cicli chiusi usa il budget variabile del ciclo in corso.
 */
export function monthlyLivingCostCents(snapshots, fin, n = AVG_CYCLES) {
  const last = sortedClosed(snapshots).slice(-n);
  const variable = last.length
    ? Math.round(last.reduce((a, s) => a + (s.expensesCents || 0), 0) / last.length)
    : (fin.budgetVariabilePianificato || 0);
  return { cents: (fin.monthlyFixedCents || 0) + variable, fromCycles: last.length };
}

/**
 * Mesi di spese coperti dalla liquidità, con lo stato: "low" sotto 3 mesi, "ok" fra 3 e 6, "good" da 6.
 * `targetMonths`: l'obiettivo scelto (3 se non indicato); `targetCents` e `missingCents` si misurano su quello.
 */
export function emergencyFund(liquidityCents, livingCostCents, targetMonths = EMERGENCY_MIN_MONTHS) {
  if (liquidityCents == null || !(livingCostCents > 0)) return null;
  const have = Math.max(0, liquidityCents);
  const months = have / livingCostCents;
  const status = months < EMERGENCY_MIN_MONTHS ? "low" : months < EMERGENCY_GOOD_MONTHS ? "ok" : "good";
  const targetCents = targetMonths * livingCostCents;
  return { months, status, targetMonths, targetCents, missingCents: Math.max(0, targetCents - have), reached: have >= targetCents };
}

/**
 * Di quanto crescono in un mese i soldi sul conto: risparmio mensile tenuto + avanzo (o meno il disavanzo),
 * media degli ultimi cicli chiusi, come in estimateLiquidity. Senza cicli chiusi, il risparmio mensile impostato.
 */
export function monthlyGrowthCents(snapshots, monthlySavingCents = 0, n = AVG_CYCLES) {
  const last = sortedClosed(snapshots).slice(-n);
  if (!last.length) return { cents: monthlySavingCents || 0, fromCycles: 0 };
  const sum = last.reduce((a, s) => a + (s.balanceCents || 0) + (s.monthlySavingCents || 0), 0);
  return { cents: Math.round(sum / last.length), fromCycles: last.length };
}

/** Quanti mesi servono per arrivare all'obiettivo a questo ritmo; null se il conto non cresce. */
export function monthsToTarget(missingCents, growthCents) {
  if (!(missingCents > 0)) return 0;
  if (!(growthCents > 0)) return null;
  return Math.ceil(missingCents / growthCents);
}

/**
 * Soldi sul conto stimati oggi: il saldo scritto una volta più, per ogni ciclo chiuso dopo quella data,
 * quello che è rimasto sul conto (risparmio mensile tenuto + avanzo, o meno il disavanzo).
 * PAC e obiettivi non contano: escono dal conto verso gli investimenti.
 * @param {{ cents: number, date: string }|null} liquidity
 * @returns {null|{ cents, baseCents, baseDate, addedCents, cycles }}
 */
export function estimateLiquidity(liquidity, snapshots, moves = []) {
  if (!liquidity || !Number.isFinite(liquidity.cents)) return null;
  const after = closedFrom(snapshots, liquidity);
  /* soldi usciti dalla Cassa risparmi: investiti o spesi dai risparmi */
  const out = movesAfter(liquidity, moves)
    .reduce((a, m) => a + (m.kind === "destina" ? (m.investCents || 0) : m.kind === "spesa" ? (m.amountCents || 0) : 0), 0);
  const added = after.reduce((a, s) => a + (s.balanceCents || 0) + (s.monthlySavingCents || 0) - (s.startDate < liquidity.date ? liquidity.cycleRefCents : 0), 0) - out;
  return { cents: Math.max(0, liquidity.cents + added), baseCents: liquidity.cents, baseDate: liquidity.date, addedCents: added, cycles: after.length };
}

