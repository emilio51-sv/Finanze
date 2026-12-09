/**
 * Spese fisse registrate in automatico alla data giusta.
 * Modulo puro: la data di oggi è sempre un argomento.
 *
 * Una spesa fissa con `autoPost` crea, nel giorno dell'addebito, un movimento con `recurringId`.
 * Quei movimenti NON pesano sul budget variabile: la loro quota mensile è già sottratta a inizio
 * ciclo (vedi budget.js). Servono a vedere l'addebito nei movimenti senza doverlo digitare.
 * `postedThrough` ricorda fino a che giorno sono già stati creati, così nulla viene ricreato
 * dopo un'eliminazione e nulla viene registrato a ritroso dopo l'aggiornamento.
 */
import { toLocalDateString, parseLocalDateString, addDays } from "./dates.js";

/** Mesi tra un addebito e il successivo. */
export const FREQUENCY_MONTHS = { monthly: 1, quarterly: 3, annual: 12 };
/** Limite di sicurezza per chi non apre l'app da molto tempo. */
const MAX_PER_ITEM = 36;

/** Giorno `day` del mese indicato, senza sforare a fine mese (31 → 30 aprile). */
function clampedDate(year, monthIndex, day) {
  const last = new Date(year, monthIndex + 1, 0).getDate();
  return new Date(year, monthIndex, Math.min(day, last));
}

/** Movimento creato in automatico da una spesa fissa? */
export const isAutoPosted = (t) => typeof t.recurringId === "string" && t.recurringId !== "";

/**
 * Date di addebito di `r` comprese fra `fromStr` (escluso) e `toStr` (incluso).
 * Senza `startDate` solo le mensili hanno un calendario: per trimestrali e annuali non si sa il mese.
 */
export function dueDatesBetween(r, fromStr, toStr) {
  const step = FREQUENCY_MONTHS[r.frequency] || 1;
  const day = r.day || 1;
  let anchor;
  if (r.startDate) {
    anchor = parseLocalDateString(r.startDate);
  } else if (step === 1) {
    const from = parseLocalDateString(fromStr);
    anchor = clampedDate(from.getFullYear(), from.getMonth() - 1, day);
  } else {
    return [];
  }
  const out = [];
  for (let i = 0, guard = 0; guard < 1200; i++, guard++) {
    const d = toLocalDateString(clampedDate(anchor.getFullYear(), anchor.getMonth() + i * step, day));
    if (d > toStr) break;
    if (d > fromStr) out.push(d);
  }
  return out;
}

/** Prossima data di addebito da oggi incluso, o null se il calendario non è noto. */
export function nextDueDate(r, today) {
  const todayStr = toLocalDateString(today);
  const from = toLocalDateString(addDays(today, -1));
  const horizon = toLocalDateString(addDays(today, 400));
  return dueDatesBetween(r, from, horizon).find((d) => d >= todayStr) || null;
}

/**
 * Movimenti da creare oggi per le spese fisse automatiche (gli id sono deterministici,
 * quindi un movimento già presente non viene mai duplicato).
 */
export function pendingPostings(data, today) {
  const todayStr = toLocalDateString(today);
  const yesterday = toLocalDateString(addDays(today, -1));
  const ids = new Set(data.transactions.map((t) => t.id));
  const out = [];
  for (const r of data.recurring) {
    if (!r.autoPost || r.active === false) continue;
    const from = r.postedThrough || yesterday;
    const dates = dueDatesBetween(r, from, todayStr).slice(-MAX_PER_ITEM);
    for (const date of dates) {
      const id = `auto_${r.id}_${date}`;
      if (ids.has(id)) continue;
      out.push({ id, type: "expense", amountCents: r.amountCents, categoryId: r.categoryId, date, note: r.name, createdAt: 0, recurringId: r.id });
    }
  }
  return out;
}

/** Addebiti automatici dei prossimi `days` giorni (oggi escluso), dal più vicino. */
export function upcomingDues(data, today, days = 1) {
  const todayStr = toLocalDateString(today);
  const end = toLocalDateString(addDays(today, days));
  const out = [];
  for (const r of data.recurring) {
    if (!r.autoPost || r.active === false) continue;
    dueDatesBetween(r, todayStr, end).forEach((date) => out.push({ recurring: r, date }));
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Spese fisse addebitate nel ciclo fino a oggi e non (ancora) registrate come movimento: quelle con un
 * calendario contano dal giorno dell'addebito; quelle senza data (trimestrali o annuali senza mese)
 * contano a inizio ciclo con la loro quota mensile, per prudenza.
 * Le automatiche già registrate sono escluse: si contano dai loro movimenti.
 */
export function fixedDueUnpostedCents(data, startStr, todayStr) {
  const ids = new Set((data.transactions || []).map((t) => t.id));
  const from = toLocalDateString(addDays(parseLocalDateString(startStr), -1));
  let cents = 0;
  for (const r of data.recurring || []) {
    if (!r || r.active === false) continue;
    const step = FREQUENCY_MONTHS[r.frequency] || 1;
    if (!r.startDate && step !== 1) { cents += Math.round((r.amountCents || 0) / step); continue; }
    for (const d of dueDatesBetween(r, from, todayStr)) if (!ids.has(`auto_${r.id}_${d}`)) cents += r.amountCents || 0;
  }
  return cents;
}
