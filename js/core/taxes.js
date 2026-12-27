/**
 * Tasse da pagare. Modulo puro: riceve dati e date, non salva nulla.
 *
 * Una tassa (`taxes`) ha nome, importo e scadenza, scritti dalla persona: l'app non calcola quanto è dovuto.
 * Con `setAside` a ogni stipendio se ne mette da parte una quota: quanto manca diviso gli stipendi che
 * restano prima della scadenza. Ogni quota è scritta in `contributions` [{ cycle, cents }] con l'inizio del
 * suo ciclo, e si toglie da quello che si può spendere in quel ciclo (vedi budget.js). I soldi messi da
 * parte restano sul conto in una riga loro, separata dalla Cassa risparmi (vedi liquidita.js).
 *
 * Al pagamento escono prima i soldi messi da parte; il resto esce dal budget del ciclo (un movimento) o
 * dalla Cassa. Le quote già tolte dai cicli restano scritte anche dopo il pagamento o l'eliminazione:
 * così nulla viene contato due volte e i cicli chiusi non cambiano.
 */
import { parseLocalDateString, toLocalDateString } from "./dates.js";
import { getPayrollCycle, getPayrollPayments } from "./cycle.js";

/** Da quanti giorni prima della scadenza l'avviso compare in Oggi. */
export const TAX_ALERT_DAYS = 14;

const isOpen = (t) => Boolean(t) && !t.paid && !t.removed;
const total = (list) => (list || []).reduce((a, c) => a + c.cents, 0);

/** Tasse ancora da pagare, dalla scadenza più vicina. */
export const openTaxes = (taxes) => (taxes || []).filter(isOpen).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name));
/** Tasse pagate, dall'ultima. */
export const paidTaxes = (taxes) => (taxes || []).filter((t) => t && t.paid && !t.removed).sort((a, b) => b.paid.date.localeCompare(a.paid.date));

/** Quanto è già stato messo da parte per una tassa. */
export const taxSavedCents = (tax) => total(tax.contributions);

/** Soldi messi da parte per tutte le tasse ancora da pagare: sono sul conto, ma non si spendono. */
export const taxReserveCents = (taxes) => openTaxes(taxes).reduce((a, t) => a + taxSavedCents(t), 0);

/** Quote per le tasse tolte fra due date incluse, comprese quelle di tasse già pagate. */
export const taxCentsBetween = (taxes, startStr, endStr) =>
  (taxes || []).reduce((a, t) => a + total((t.contributions || []).filter((c) => c.cycle >= startStr && c.cycle <= endStr)), 0);

/** Stipendi utili per mettere da parte i soldi: quello del ciclo che inizia in `cycleStart` e i successivi prima della scadenza; minimo 1. */
export function salariesBefore(cycleStart, dueDateStr) {
  const d = parseLocalDateString(dueDateStr);
  const months = (d.getFullYear() - cycleStart.getFullYear()) * 12 + (d.getMonth() - cycleStart.getMonth());
  return Math.max(1, months + (d.getDate() > cycleStart.getDate() ? 1 : 0));
}

/** Ciclo in corso, solo se è aperto da uno stipendio vero: senza stipendio non c'è nulla da mettere da parte. */
function salaryCycle(settings, refDate) {
  const cycle = getPayrollCycle(settings, refDate);
  return getPayrollPayments(settings).some((p) => p.date === cycle.startStr && p.amountCents > 0) ? cycle : null;
}

const inCycle = (c, cycle) => c.cycle >= cycle.startStr && c.cycle <= cycle.endStr;

/**
 * La tassa con la quota del ciclo in corso ricalcolata (dopo averla aggiunta o modificata).
 * Le quote dei cicli chiusi non cambiano. Senza `setAside` la quota del ciclo in corso torna spendibile.
 */
export function withCurrentQuota(tax, settings, refDate) {
  const cycle = getPayrollCycle(settings, refDate);
  const contributions = (tax.contributions || []).filter((c) => !inCycle(c, cycle));
  if (tax.setAside && isOpen(tax) && salaryCycle(settings, refDate)) {
    const missing = Math.max(0, tax.amountCents - total(contributions));
    const cents = Math.ceil(missing / salariesBefore(cycle.start, tax.dueDate));
    if (cents > 0) contributions.push({ cycle: cycle.startStr, cents });
  }
  return { ...tax, contributions };
}

/**
 * Mette da parte la quota del ciclo in corso per ogni tassa che la prevede e non l'ha ancora avuta.
 * @returns {{ taxes: object[], changed: boolean }}
 */
export function creditTaxes(taxes, settings, refDate) {
  const cycle = salaryCycle(settings, refDate);
  let changed = false;
  const out = (taxes || []).map((t) => {
    if (!cycle || !isOpen(t) || !t.setAside || (t.contributions || []).some((c) => inCycle(c, cycle))) return t;
    const next = withCurrentQuota(t, settings, refDate);
    if (next.contributions.length === (t.contributions || []).length) return t;
    changed = true;
    return next;
  });
  return { taxes: out, changed };
}

/** Quota del ciclo in corso di una tassa e quanti stipendi restano. */
export function taxPlan(tax, settings, refDate) {
  const cycle = getPayrollCycle(settings, refDate);
  const savedCents = taxSavedCents(tax);
  return {
    savedCents,
    missingCents: Math.max(0, tax.amountCents - savedCents),
    quotaCents: total((tax.contributions || []).filter((c) => inCycle(c, cycle))),
    salaries: salariesBefore(cycle.start, tax.dueDate)
  };
}

/** Giorni alla scadenza (negativi se è passata) e stato: "over" scaduta, "warn" vicina, "ok". */
export function taxDue(tax, today) {
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((parseLocalDateString(tax.dueDate) - t0) / 86400000);
  return { days, status: days < 0 ? "over" : days <= TAX_ALERT_DAYS ? "warn" : "ok" };
}

/** Da dove escono i soldi per pagare `paidCents`: prima quelli da parte; se erano di più, l'avanzo va in Cassa. */
export function paymentSplit(tax, paidCents) {
  const saved = taxSavedCents(tax);
  return { fromSavedCents: Math.min(saved, paidCents), restCents: Math.max(0, paidCents - saved), surplusCents: Math.max(0, saved - paidCents) };
}

/** Quote messe da parte nei cicli prima di quello in corso. */
export function closedContributions(tax, settings, refDate) {
  const start = getPayrollCycle(settings, refDate).startStr;
  return (tax.contributions || []).filter((c) => c.cycle < start);
}

/** Data di pagamento accettata: dentro il ciclo in corso e non nel futuro, così i cicli chiusi non cambiano. */
export function payDateRange(settings, refDate) {
  return { min: getPayrollCycle(settings, refDate).startStr, max: toLocalDateString(refDate) };
}
