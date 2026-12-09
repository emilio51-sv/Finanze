/**
 * Obiettivi di risparmio: quanto manca e quanto mettere da parte a ogni ciclo per arrivarci
 * entro la data scelta. Un ciclo vale circa un mese (lo stipendio è mensile).
 * Modulo puro: la data di oggi è un argomento.
 */
import { parseLocalDateString, toLocalDateString, addMonthsClamped } from "./dates.js";
import { getPayrollCycle } from "./cycle.js";

/** Cicli (mesi) che restano da oggi alla scadenza, contando quello in corso; minimo 1. */
export function cyclesUntil(today, deadlineStr) {
  const d = parseLocalDateString(deadlineStr);
  const months = (d.getFullYear() - today.getFullYear()) * 12 + (d.getMonth() - today.getMonth());
  return Math.max(1, months + (d.getDate() >= today.getDate() ? 1 : 0));
}

/**
 * @returns {{ status: "none"|"done"|"on-track"|"behind"|"late", missingCents: number,
 *   neededCents: number|null, cyclesLeft: number|null, finishDate: string|null }}
 *   status "none": senza obiettivo finale; neededCents: quota a ciclo per arrivare in tempo;
 *   finishDate: quando ci arrivi con la quota attuale.
 */
export function goalPlan(goal, today) {
  const target = goal.targetCents || 0;
  const current = goal.currentCents || 0;
  const monthly = goal.monthlyCents || 0;
  if (target <= 0) return { status: "none", missingCents: 0, neededCents: null, cyclesLeft: null, finishDate: null };
  const missingCents = Math.max(0, target - current);
  if (missingCents === 0) return { status: "done", missingCents, neededCents: 0, cyclesLeft: 0, finishDate: null };
  const finishDate = monthly > 0 ? toLocalDateString(addMonthsClamped(today, Math.ceil(missingCents / monthly) - 1)) : null;
  if (!goal.deadline) return { status: "on-track", missingCents, neededCents: null, cyclesLeft: null, finishDate };
  if (goal.deadline < toLocalDateString(today)) return { status: "late", missingCents, neededCents: missingCents, cyclesLeft: 0, finishDate };
  const cyclesLeft = cyclesUntil(today, goal.deadline);
  const neededCents = Math.ceil(missingCents / cyclesLeft);
  return { status: monthly >= neededCents ? "on-track" : "behind", missingCents, neededCents, cyclesLeft, finishDate };
}

/**
 * Inizi di ciclo dopo `afterStr` fino al ciclo che contiene `refDate` compreso, dal più recente.
 * Segue gli stipendi registrati e, dove mancano, la stima a giorno fisso.
 */
export function cycleStartsSince(settings, afterStr, refDate) {
  const out = [];
  let d = refDate;
  for (let i = 0; i < 1200; i++) {
    const c = getPayrollCycle(settings, d);
    if (c.startStr <= afterStr) break;
    out.push(c.startStr);
    d = new Date(c.start.getFullYear(), c.start.getMonth(), c.start.getDate() - 1);
  }
  return out;
}

/**
 * Quota di ogni piano versata a inizio ciclo: il saldo (`currentCents`) cresce di `monthlyCents`
 * per ogni ciclo iniziato dopo `creditedCycle` (inizio dell'ultimo ciclo già contato).
 * Un piano senza `creditedCycle` (salvato prima di questa regola) riceve la quota del ciclo in corso.
 * @returns {{ goals: object[], changed: boolean }}
 */
export function creditGoals(goals, settings, refDate) {
  const currentStart = getPayrollCycle(settings, refDate).startStr;
  let changed = false;
  const out = (goals || []).map((g) => {
    if (!g || typeof g !== "object") return g;
    if (g.creditedCycle && g.creditedCycle >= currentStart) return g;
    const n = g.creditedCycle ? cycleStartsSince(settings, g.creditedCycle, refDate).length : 1;
    changed = true;
    return { ...g, currentCents: (g.currentCents || 0) + n * (g.monthlyCents || 0), creditedCycle: currentStart };
  });
  return { goals: out, changed };
}
