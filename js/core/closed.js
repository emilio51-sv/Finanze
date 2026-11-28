/**
 * Modifiche a cicli già chiusi: movimenti o stipendi inseriti a posteriori.
 *
 * Alla chiusura un ciclo viene fotografato (cycleSnapshots) con le regole di allora: quota
 * mensile delle spese fisse, accantonamento e risparmio mensile. Se in seguito cambia un
 * movimento di quel periodo, o arriva uno stipendio con data passata, le fotografie si
 * ricalcolano: le regole restano quelle di allora, i numeri seguono i movimenti. Il riporto
 * (risparmi o debito) sui cicli successivi si aggiorna di conseguenza.
 * Modulo puro: la data di riferimento è passata come argomento.
 */
import { toLocalDateString, parseLocalDateString } from "./dates.js";
import { getPayrollPayments, getPayrollCycle } from "./cycle.js";
import { formatValuta } from "./money.js";
import {
  createCycleSnapshot, getMonthlyFixedCents, getMonthlyPacCents, getSavingSplit, calculateHistoricalReserves
} from "./budget.js";

/** Le regole di un ciclo: dalla sua fotografia, da quella che copriva la sua data, o le attuali. */
function rulesFor(old, date, current) {
  const own = old.find((s) => s.startDate === date) || old.find((s) => s.startDate <= date && date <= s.endDate);
  if (!own) return current;
  return {
    fixed: Number.isInteger(own.monthlyFixedCents) ? own.monthlyFixedCents : current.fixed,
    pac: Number.isInteger(own.monthlyPacCents) ? own.monthlyPacCents : current.pac,
    saving: Number.isInteger(own.monthlySavingCents) ? own.monthlySavingCents : 0
  };
}

/**
 * Fotografie di tutti i cicli chiusi fino a `refDate`, ricalcolate sui movimenti e sugli
 * stipendi attuali, con le regole congelate di ogni ciclo.
 */
export function rebuildSnapshots(data, refDate) {
  const old = Array.isArray(data.cycleSnapshots) ? data.cycleSnapshots : [];
  const payments = getPayrollPayments(data.settings);
  const todayStr = toLocalDateString(refDate);
  const current = { fixed: getMonthlyFixedCents(data), pac: getMonthlyPacCents(data), saving: getSavingSplit(data).savingCents };
  const out = [];
  for (let i = 0; i < payments.length - 1; i++) {
    const payment = payments[i], next = payments[i + 1];
    if (next.date > todayStr) break;
    const r = rulesFor(old, payment.date, current);
    out.push({ ...createCycleSnapshot(data, payment, next, r.fixed, r.pac), monthlySavingCents: r.saving });
  }
  return out;
}

/** Cicli il cui saldo o i cui confini cambiano fra due elenchi di fotografie. */
export function diffSnapshots(before, after) {
  const b = new Map(before.map((s) => [s.startDate, s]));
  const a = new Map(after.map((s) => [s.startDate, s]));
  const starts = [...new Set([...b.keys(), ...a.keys()])].sort();
  return starts.flatMap((start) => {
    const x = b.get(start), y = a.get(start);
    if (x && y && x.balanceCents === y.balanceCents && x.endDate === y.endDate) return [];
    return [{ startDate: start, endDate: (y || x).endDate, beforeCents: x ? x.balanceCents : null, afterCents: y ? y.balanceCents : null }];
  });
}

const reserves = (data, refDate) => {
  const cycle = getPayrollCycle(data.settings, refDate);
  return calculateHistoricalReserves(data, cycle, getMonthlyFixedCents(data), getMonthlyPacCents(data));
};

/**
 * Cosa cambierebbe applicando `mutate` (che modifica una copia dei dati) sui cicli chiusi.
 * @returns {{ changes: object[], risparmiDelta: number, debitoDelta: number, data: object }}
 *   `data` è la copia modificata con le fotografie già ricalcolate.
 */
export function previewClosedChange(data, mutate, refDate) {
  const next = JSON.parse(JSON.stringify(data));
  mutate(next);
  next.cycleSnapshots = rebuildSnapshots(next, refDate);
  const changes = diffSnapshots(data.cycleSnapshots || [], next.cycleSnapshots);
  const r0 = reserves(data, refDate), r1 = reserves(next, refDate);
  return { changes, risparmiDelta: r1.risparmiCents - r0.risparmiCents, debitoDelta: r1.debitoCents - r0.debitoCents, data: next };
}

/** Vero se `dateStr` cade in un ciclo già chiuso, prima del ciclo in corso. */
export function isInClosedCycle(data, dateStr, refDate) {
  const current = getPayrollCycle(data.settings, refDate);
  return dateStr < current.startStr;
}

const day = (dateStr) => parseLocalDateString(dateStr).toLocaleDateString("it-IT", { day: "numeric", month: "short" });
const signed = (c) => `${c > 0 ? "+" : c < 0 ? "−" : ""}${formatValuta(Math.abs(c))}`;

/**
 * Frase breve per l'anteprima e per l'avviso dopo il salvataggio.
 * @returns {string} vuota se nulla cambia
 */
export function describeClosedChange({ changes, risparmiDelta, debitoDelta }) {
  if (!changes.length && !risparmiDelta && !debitoDelta) return "";
  const parts = [];
  const shown = changes.slice(0, 2).map((c) => {
    const name = `Ciclo ${day(c.startDate)} – ${day(c.endDate)}`;
    if (c.beforeCents === null) return `${name}: si chiude con saldo ${signed(c.afterCents)}`;
    if (c.afterCents === null) return `${name}: tolto`;
    return `${name}: saldo ${signed(c.beforeCents)} → ${signed(c.afterCents)}`;
  });
  parts.push(...shown);
  if (changes.length > 2) parts.push(`altri ${changes.length - 2} cicli`);
  if (risparmiDelta) parts.push(`risparmi ${signed(risparmiDelta)}`);
  if (debitoDelta) parts.push(`debito riportato ${signed(debitoDelta)}`);
  return parts.join(" · ");
}
