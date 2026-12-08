/**
 * Cicli di stipendio. Ogni ciclo va dalla data di un accredito alla vigilia del successivo;
 * finché il prossimo non è registrato, la fine è stimata a circa un mese.
 * Modulo puro: la data di riferimento è sempre passata come argomento.
 */
import { toLocalDateString, parseLocalDateString, addMonthsClamped } from "./dates.js";

/** Ciclo "a giorno fisso" usato quando non esiste ancora alcun accredito. */
export function getCycleRange(refDate, salaryDay = 28) {
  const currentDay = refDate.getDate();
  const year = refDate.getFullYear();
  const month = refDate.getMonth();
  let startYear = year;
  let startMonth = month;
  if (currentDay < salaryDay) {
    startMonth = month - 1;
    if (startMonth < 0) { startMonth = 11; startYear = year - 1; }
  }
  const startDate = new Date(startYear, startMonth, salaryDay);
  let endYear = startYear;
  let endMonth = startMonth + 1;
  if (endMonth > 11) { endMonth = 0; endYear = startYear + 1; }
  const endDate = new Date(endYear, endMonth, salaryDay - 1);
  return { start: startDate, end: endDate, startStr: toLocalDateString(startDate), endStr: toLocalDateString(endDate) };
}

/** Accrediti validi, ordinati per data (accetta anche il vecchio formato `monthlySalaries`). */
export function getPayrollPayments(settings) {
  const payments = Array.isArray(settings.payrollPayments)
    ? settings.payrollPayments
    : Object.entries(settings.monthlySalaries || {}).map(([date, amountCents]) => ({ date, amountCents }));
  return payments
    .filter((payment) => payment && /^\d{4}-\d{2}-\d{2}$/.test(payment.date) && Number.isFinite(payment.amountCents))
    .map((payment) => ({ date: payment.date, amountCents: payment.amountCents }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Ultimo giorno di un ciclo: la vigilia del prossimo accredito. */
export function cycleEndBefore(nextDateStr) {
  const nextDate = parseLocalDateString(nextDateStr);
  return new Date(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate() - 1);
}

export function getPayrollCycle(settings, refDate) {
  const todayStr = toLocalDateString(refDate);
  const payments = getPayrollPayments(settings);
  const currentPayment = payments.filter((payment) => payment.date <= todayStr).pop();
  if (!currentPayment) return getCycleRange(refDate, settings.salaryDay || 28);
  const start = parseLocalDateString(currentPayment.date);
  const knownNextPayment = payments.find((payment) => payment.date > currentPayment.date);
  let nextDate = knownNextPayment ? parseLocalDateString(knownNextPayment.date) : null;
  let expectedNextStr = null;
  let salaryOverdueDays = 0;
  if (!nextDate) {
    const expected = addMonthsClamped(start, 1);
    expectedNextStr = toLocalDateString(expected);
    const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
    const late = Math.round((today.getTime() - expected.getTime()) / 86400000);
    if (late < 0) {
      nextDate = expected;
    } else if (late < SALARY_GRACE_DAYS) {
      /* Stipendio atteso ma non ancora registrato: il ciclo si allunga di un giorno alla volta
         (finisce oggi), invece di saltare avanti di un mese e far crollare la quota. */
      nextDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
      salaryOverdueDays = late + 1;
    } else {
      /* Ritardo molto lungo: probabilmente gli stipendi non vengono più registrati. */
      nextDate = expected;
      while (toLocalDateString(nextDate) <= todayStr) nextDate = addMonthsClamped(nextDate, 1);
    }
  }
  const end = new Date(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate() - 1);
  return { start, end, startStr: toLocalDateString(start), endStr: toLocalDateString(end), expectedNextStr, salaryOverdueDays };
}

/** Giorni di attesa dello stipendio oltre la data prevista prima di tornare alla stima mensile. */
export const SALARY_GRACE_DAYS = 20;

/**
 * Stipendio da confermare: dal giorno previsto (un mese dopo l'ultimo accredito) finché non
 * viene registrato. Propone l'importo dell'ultimo accredito.
 * @returns {{ expectedDate: string, amountCents: number, daysLate: number } | null}
 */
export function getSalaryDue(settings, refDate) {
  const cycle = getPayrollCycle(settings, refDate);
  if (!cycle.salaryOverdueDays) return null;
  const last = getPayrollPayments(settings).filter((p) => p.date <= cycle.startStr).pop();
  if (!last) return null;
  return { expectedDate: cycle.expectedNextStr, amountCents: last.amountCents, daysLate: cycle.salaryOverdueDays - 1 };
}

/** Giorni totali, trascorsi (oggi incluso) e rimanenti (oggi incluso); mai meno di 1. */
export function getDaysMetrics(cycle, today) {
  const oneDay = 1000 * 60 * 60 * 24;
  const startMs = cycle.start.getTime();
  const endMs = cycle.end.getTime();
  const todayMs = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const totalDays = Math.max(1, Math.round((endMs - startMs) / oneDay) + 1);
  const daysPassed = Math.max(1, Math.min(totalDays, Math.round((todayMs - startMs) / oneDay) + 1));
  const daysRemaining = Math.max(1, Math.round((endMs - todayMs) / oneDay) + 1);
  return { totalDays, daysPassed, daysRemaining };
}

/** Data di riferimento spostata di `offset` mesi, senza saltare il 29–31. */
export function getOffsetDate(now, offset) {
  const day = now.getDate();
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d;
}

