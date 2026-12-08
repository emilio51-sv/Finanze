/**
 * Previsione della spesa variabile a fine ciclo. Modulo puro.
 *
 * Non moltiplica più lo speso per i giorni del ciclo: separa gli acquisti una tantum
 * (contati una volta sola) dalla spesa abituale, e stima il ritmo dei giorni che restano
 * fondendo quello di questo ciclo con quello dei cicli passati. All'inizio del ciclo pesa
 * di più lo storico; man mano che passano i giorni pesa di più il ciclo in corso.
 * Senza storico il riferimento è il ritmo pianificato (spendibile ÷ giorni del ciclo).
 *
 *   ritmo     = w · ritmo di questo ciclo + (1 − w) · ritmo di riferimento,  w = giorni chiusi / (giorni chiusi + 7)
 *   previsto  = già spesi + resto di oggi + ritmo × giorni dopo oggi
 *   forchetta = previsto ± una quota dei giorni che restano, più larga se i cicli passati variano molto
 */
import { toLocalDateString, parseLocalDateString, addDays, dayIndex } from "./dates.js";
import { isAutoPosted } from "./recurring.js";
import { getPayrollPayments, cycleEndBefore } from "./cycle.js";

/** Cicli passati considerati. */
export const HISTORY_CYCLES = 3;
/** Giorni "virtuali" del riferimento: con 7 giorni chiusi ciclo in corso e storico pesano uguale. */
export const PRIOR_DAYS = 7;
/**
 * Una spesa è una tantum se vale almeno ONE_OFF_DAYS giorni di spesa abituale (media al giorno
 * dei cicli passati, o del piano senza storico) e comunque almeno ONE_OFF_MIN_CENTS.
 * Così la spesa settimanale o un pieno restano spesa abituale; scarpe, gomme o un volo no.
 */
export const ONE_OFF_MIN_CENTS = 7500;
export const ONE_OFF_DAYS = 6;

const isExpense = (t) => t.type === "expense" && !isAutoPosted(t);
const total = (list) => list.reduce((a, b) => a + b, 0);
function median(list) {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Ultimi cicli chiusi prima di `cycle`, con gli importi delle spese variabili.
 * I cicli senza alcuna spesa registrata sono esclusi: di solito vuol dire che l'app non era usata.
 * @returns {{ startDate: string, days: number, amounts: number[] }[]}
 */
export function forecastHistory(data, cycle, max = HISTORY_CYCLES) {
  const payments = getPayrollPayments(data.settings);
  const out = [];
  for (let i = 0; i < payments.length - 1; i++) {
    const p = payments[i], next = payments[i + 1];
    if (next.date > cycle.startStr) break;
    const endStr = toLocalDateString(cycleEndBefore(next.date));
    const days = dayIndex(parseLocalDateString(p.date), endStr) + 1;
    const amounts = data.transactions.filter((t) => isExpense(t) && t.date >= p.date && t.date <= endStr).map((t) => t.amountCents);
    if (days > 0 && amounts.length) out.push({ startDate: p.date, days, amounts });
  }
  return out.slice(-max);
}

/**
 * @param fin      risultato di computeFinancials
 * @param history  risultato di forecastHistory (vuoto = nessuno storico)
 * @param refDate  data di riferimento; se il ciclo è già finito la previsione è lo speso
 */
export function computeForecast(fin, history = [], refDate = null) {
  const spent = fin.variableExpensesCents;
  const budget = fin.budgetVariabilePianificato;
  const expenses = fin.cycleTransactions.filter(isExpense);
  const planRate = Math.max(0, budget) / fin.totalDays;
  const dailyRef = history.length ? median(history.map((h) => total(h.amounts) / h.days)) : planRate;
  const thresholdCents = Math.round(Math.max(ONE_OFF_MIN_CENTS, ONE_OFF_DAYS * dailyRef));
  const isOneOff = (c) => c >= thresholdCents;
  const oneOffs = expenses.filter((t) => isOneOff(t.amountCents));

  const closed = refDate ? toLocalDateString(refDate) > fin.cycle.endStr : false;
  const base = { thresholdCents, oneOffs, oneOffCents: total(oneOffs.map((t) => t.amountCents)), historyCycles: history.length };
  if (closed) {
    return finish(fin, { ...base, projectedExpenses: spent, lowCents: spent, highCents: spent, rateCents: 0, rateNowCents: 0,
      priorRateCents: 0, prior: "none", completedDays: fin.totalDays, daysAfterToday: 0, confidence: "final" });
  }

  const todayStr = toLocalDateString(addDays(fin.cycle.start, fin.daysPassed - 1));
  const completedDays = fin.daysPassed - 1;
  const normal = expenses.filter((t) => !isOneOff(t.amountCents));
  const normalDone = total(normal.filter((t) => t.date < todayStr).map((t) => t.amountCents));
  const normalToday = total(normal.filter((t) => t.date === todayStr).map((t) => t.amountCents));

  const histRates = history.map((h) => total(h.amounts.filter((a) => !isOneOff(a))) / h.days);
  const prior = histRates.length ? "history" : "plan";
  const priorRate = histRates.length ? median(histRates) : planRate;
  const rateNow = completedDays > 0 ? normalDone / completedDays : 0;
  const w = completedDays / (completedDays + PRIOR_DAYS);
  const rate = w * rateNow + (1 - w) * priorRate;

  const daysAfterToday = fin.totalDays - fin.daysPassed;
  const ahead = Math.max(0, rate - normalToday) + rate * daysAfterToday;
  const projected = Math.round(spent + ahead);

  /* forchetta: variabilità dei cicli passati (almeno 10%), 30% senza storico sufficiente */
  const mean = histRates.length ? total(histRates) / histRates.length : 0;
  const sd = histRates.length >= 2 ? Math.sqrt(total(histRates.map((r) => (r - mean) ** 2)) / (histRates.length - 1)) : 0;
  const spread = histRates.length >= 2 && mean > 0 ? Math.min(0.4, Math.max(0.1, sd / mean)) : 0.3;
  const half = ahead * spread;
  /* se in questo ciclo non c'è ancora stata una spesa una tantum, il limite alto ne tiene conto */
  const histOneOff = history.length ? total(history.map((h) => total(h.amounts.filter(isOneOff)))) / history.length : 0;
  const extraHigh = oneOffs.length ? 0 : histOneOff * (daysAfterToday / fin.totalDays);

  return finish(fin, {
    ...base,
    projectedExpenses: projected,
    lowCents: Math.round(Math.max(spent, projected - half)),
    highCents: Math.round(projected + half + extraHigh),
    rateCents: Math.round(rate), rateNowCents: Math.round(rateNow), priorRateCents: Math.round(priorRate), prior,
    completedDays, daysAfterToday,
    confidence: history.length >= 2 && completedDays >= 5 ? "solid" : "rough"
  });
}

/** Resto e stato rispetto allo spendibile. */
function finish(fin, f) {
  const budget = fin.budgetVariabilePianificato;
  const spent = fin.variableExpensesCents;
  const rem = (exp) => fin.availableCents - Math.max(0, exp - spent);
  const status = fin.availableCents < 0 || f.projectedExpenses > budget ? "over" : f.highCents > budget ? "warn" : "ok";
  return {
    ...f,
    projectedRemainder: rem(f.projectedExpenses),
    remainderLowCents: rem(f.highCents),
    remainderHighCents: rem(f.lowCents),
    budgetCents: budget,
    status
  };
}
