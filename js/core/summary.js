/**
 * Riepilogo di fine ciclo: com'è andata, quali categorie sono cresciute e un consiglio concreto.
 * Modulo puro: lavora su una fotografia di ciclo chiuso (cycleSnapshots) e sui movimenti.
 */
import { toLocalDateString, addDays, parseLocalDateString } from "./dates.js";
import { isAutoPosted } from "./recurring.js";

/** Giorni dopo la chiusura entro cui il riepilogo si apre da solo. */
export const SUMMARY_WINDOW_DAYS = 10;
/** Sotto questa crescita (in centesimi) una categoria non è "in crescita". */
const MIN_RISE_CENTS = 1000;

const daysBetween = (a, b) => Math.round((parseLocalDateString(b) - parseLocalDateString(a)) / 86400000);

/** Spesa variabile per categoria fra due date incluse. */
export function spendingByCategory(transactions, startStr, endStr) {
  const by = {};
  transactions.forEach((t) => {
    if (t.type !== "expense" || isAutoPosted(t) || t.date < startStr || t.date > endStr) return;
    by[t.categoryId] = (by[t.categoryId] || 0) + t.amountCents;
  });
  return by;
}

/**
 * @param {object} data  dati dell'app
 * @param {object} snap  fotografia del ciclo da riassumere
 * @returns {{ snap, days, saved, deficit, dailyAvgCents, categories, rising, tip }}
 */
export function cycleSummary(data, snap) {
  const snaps = [...(data.cycleSnapshots || [])].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const prev = snaps.filter((s) => s.startDate < snap.startDate).pop() || null;
  const days = daysBetween(snap.startDate, snap.endDate) + 1;
  const cur = spendingByCategory(data.transactions, snap.startDate, snap.endDate);
  const before = prev ? spendingByCategory(data.transactions, prev.startDate, prev.endDate) : {};
  const name = (id) => (data.categories.find((c) => c.id === id) || { nome: "Altro" }).nome;
  const categories = Object.keys({ ...cur, ...before })
    .map((id) => ({ id, name: name(id), cents: cur[id] || 0, prevCents: prev ? before[id] || 0 : null }))
    .filter((c) => c.cents > 0)
    .sort((a, b) => b.cents - a.cents);
  const rising = prev
    ? categories.filter((c) => c.cents - c.prevCents >= MIN_RISE_CENTS).sort((a, b) => (b.cents - b.prevCents) - (a.cents - a.prevCents))
    : [];
  const saved = Math.max(0, snap.balanceCents);
  const deficit = Math.max(0, -snap.balanceCents);
  return { snap, prev, days, saved, deficit, saving: savingCheck(snap), dailyAvgCents: Math.round(snap.expensesCents / days), categories, rising, tip: pickTip(snap, categories, rising) };
}

/**
 * Il risparmio mensile è stato rispettato? Viene accantonato a inizio ciclo: resta intero
 * se il ciclo non chiude in rosso, altrimenti il disavanzo se lo mangia.
 * @returns {{ targetCents, keptCents, respected }|null} null se il ciclo non aveva un risparmio mensile
 */
export function savingCheck(snap) {
  const target = snap.monthlySavingCents || 0;
  if (!(target > 0)) return null;
  const deficit = Math.max(0, -snap.balanceCents);
  return { targetCents: target, keptCents: Math.max(0, target - deficit), respected: deficit === 0 };
}

/** Un solo consiglio, il più utile, con numeri veri. */
function pickTip(snap, categories, rising) {
  const top = categories[0];
  if (snap.balanceCents < 0) {
    return top
      ? { kind: "deficit", categoryId: top.id, text: `Il ciclo si è chiuso in rosso: il debito passa al prossimo. La voce più pesante è stata ${top.name}; ridurla di un quarto vale circa ${eur(Math.round(top.cents / 4))} a ciclo.` }
      : { kind: "deficit", text: "Il ciclo si è chiuso in rosso: il debito passa al prossimo. Controlla le spese fisse e il PAC nel Piano." };
  }
  if (rising.length) {
    const r = rising[0];
    return { kind: "rising", categoryId: r.id, text: `${r.name} è cresciuta di ${eur(r.cents - r.prevCents)} rispetto al ciclo prima. Tenerla al livello precedente ti lascia quella cifra in più.` };
  }
  if (snap.balanceCents > 0) {
    return { kind: "saved", text: `Hai chiuso con ${eur(snap.balanceCents)} di avanzo, già nei risparmi. Dove destinarli lo decidi tu: puoi lasciarli come riserva o assegnarli a un obiettivo nel Piano.` };
  }
  return { kind: "even", text: "Hai chiuso in pari: ogni euro ha avuto un posto. Per il prossimo ciclo prova a lasciare un piccolo margine." };
}

/* formato locale senza dipendere da money.js (stesso formato: 1.234,56 €) */
function eur(c) {
  const abs = Math.abs(Math.round(c));
  return `${c < 0 ? "−" : ""}${String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${String(abs % 100).padStart(2, "0")} €`;
}

/**
 * Riepilogo da aprire da solo: l'ultimo ciclo chiuso, se non è già stato visto e se si è
 * chiuso da pochi giorni.
 * @returns {object|null} la fotografia
 */
export function summaryToShow(data, today) {
  const snaps = [...(data.cycleSnapshots || [])].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const last = snaps[snaps.length - 1];
  if (!last || !last.endDate) return null;
  if (data.settings.lastSummarySeen && data.settings.lastSummarySeen >= last.startDate) return null;
  const todayStr = toLocalDateString(today);
  const closedOn = toLocalDateString(addDays(parseLocalDateString(last.endDate), 1));
  if (todayStr < closedOn || daysBetween(closedOn, todayStr) > SUMMARY_WINDOW_DAYS) return null;
  return last;
}

/**
 * Quanto è stato messo da parte finora, per la scheda in Oggi: la parte di risparmio mensile
 * davvero tenuta nei cicli chiusi (vedi `savingCheck`) più gli avanzi accumulati (`risparmiCents`
 * di `computeFinancials`, già al netto dei disavanzi). Solo cicli chiusi prima di `cycleStartStr`.
 */
export function cumulativeSavings(snapshots, cycleStartStr, surplusCents) {
  const closed = (snapshots || []).filter((s) => s.endDate < cycleStartStr);
  const savingCents = closed.reduce((a, s) => a + (savingCheck(s)?.keptCents || 0), 0);
  const surplus = Math.max(0, surplusCents || 0);
  return { totalCents: savingCents + surplus, savingCents, surplusCents: surplus, cycles: closed.length };
}
