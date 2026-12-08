/**
 * Indicatori di salute finanziaria oltre il ciclo: tasso di risparmio, fondo di emergenza,
 * andamento su più cicli e patrimonio netto. Modulo puro: riceve dati e date, non salva nulla.
 *
 * Tasso di risparmio di un ciclo chiuso = (accantonato a inizio ciclo + saldo a fine ciclo) ÷ entrate.
 * Il saldo può essere negativo: un ciclo in rosso riduce quanto è stato davvero messo da parte.
 * Fondo di emergenza in mesi = liquidità ÷ (spese fisse mensili + media delle spese variabili).
 */
import { parseLocalDateString } from "./dates.js";

/** Cicli chiusi usati per le medie. */
export const AVG_CYCLES = 3;
/** Cicli mostrati nell'andamento. */
export const TREND_CYCLES = 6;
/** Riferimento comune per il fondo di emergenza, in mesi di spese. */
export const EMERGENCY_MIN_MONTHS = 3;
export const EMERGENCY_GOOD_MONTHS = 6;
/** Dopo tanti giorni il patrimonio inserito a mano è da aggiornare. */
export const NET_WORTH_STALE_DAYS = 35;

export const NET_WORTH_FIELDS = ["liquidityCents", "investmentsCents", "pensionCents", "otherCents", "debtCents"];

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

/** Ultimi cicli chiusi con spese variabili, tasso di risparmio e media mobile delle spese su 3 cicli. */
export function cycleTrend(snapshots, n = TREND_CYCLES) {
  const all = sortedClosed(snapshots);
  const rows = all.map((s, i) => {
    const win = all.slice(Math.max(0, i - AVG_CYCLES + 1), i + 1);
    const r = cycleSavingRate(s);
    return {
      startDate: s.startDate,
      endDate: s.endDate,
      expensesCents: s.expensesCents || 0,
      avgExpensesCents: Math.round(win.reduce((a, x) => a + (x.expensesCents || 0), 0) / win.length),
      rate: r ? r.rate : null,
      savedCents: r ? r.savedCents : null
    };
  });
  return rows.slice(-n);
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

/** Mesi di spese coperti dalla liquidità, con lo stato: "low" sotto 3 mesi, "ok" fra 3 e 6, "good" da 6. */
export function emergencyFund(liquidityCents, livingCostCents) {
  if (liquidityCents == null || !(livingCostCents > 0)) return null;
  const months = Math.max(0, liquidityCents) / livingCostCents;
  const status = months < EMERGENCY_MIN_MONTHS ? "low" : months < EMERGENCY_GOOD_MONTHS ? "ok" : "good";
  return { months, status, missingCents: Math.max(0, EMERGENCY_MIN_MONTHS * livingCostCents - Math.max(0, liquidityCents)) };
}

/** Patrimonio netto di una voce: tutto quello che hai meno i debiti. */
export const netWorthTotal = (e) =>
  (e.liquidityCents || 0) + (e.investmentsCents || 0) + (e.pensionCents || 0) + (e.otherCents || 0) - (e.debtCents || 0);

/** Voci del patrimonio dalla più vecchia alla più recente. */
export const sortNetWorth = (list) => [...(list || [])].sort((a, b) => a.date.localeCompare(b.date));

/**
 * Ultima voce del patrimonio, variazione rispetto alla precedente e se è da aggiornare.
 * @returns {null|{ entry, totalCents, changeCents, prevDate, ageDays, stale }}
 */
export function netWorthSummary(list, todayStr) {
  const s = sortNetWorth(list);
  if (!s.length) return null;
  const entry = s[s.length - 1], prev = s.length > 1 ? s[s.length - 2] : null;
  const totalCents = netWorthTotal(entry);
  const ageDays = Math.round((parseLocalDateString(todayStr) - parseLocalDateString(entry.date)) / 86400000);
  return {
    entry, totalCents,
    changeCents: prev ? totalCents - netWorthTotal(prev) : null,
    prevDate: prev ? prev.date : null,
    ageDays, stale: ageDays >= NET_WORTH_STALE_DAYS
  };
}

/** Id della voce del mese: un aggiornamento nello stesso mese sostituisce il precedente. */
export const netWorthId = (dateStr) => `nw_${dateStr.slice(0, 7)}`;
