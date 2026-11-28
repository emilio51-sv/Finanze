/**
 * Obiettivi di risparmio: quanto manca e quanto mettere da parte a ogni ciclo per arrivarci
 * entro la data scelta. Un ciclo vale circa un mese (lo stipendio è mensile).
 * Modulo puro: la data di oggi è un argomento.
 */
import { parseLocalDateString, toLocalDateString, addMonthsClamped } from "./dates.js";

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
