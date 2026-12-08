/**
 * Suggerimenti dal proprio storico, per registrare una spesa con meno tocchi.
 * Modulo puro: la data di riferimento è sempre un argomento.
 */
import { toLocalDateString } from "./dates.js";

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

/** Uscite inserite a mano (non le fisse automatiche) negli ultimi `days` giorni. */
function recentExpenses(transactions, refDate, days) {
  const from = toLocalDateString(new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() - days + 1));
  const to = toLocalDateString(refDate);
  return (transactions || []).filter((t) => t && t.type === "expense" && !t.recurringId && t.amountCents > 0 && t.date >= from && t.date <= to);
}

const newer = (a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0);

/**
 * Le spese che si ripetono (stessa descrizione e categoria; senza descrizione, stesso importo),
 * le più frequenti prima. L'importo proposto è quello usato più spesso (a parità, il più recente).
 * Servono almeno `minCount` volte negli ultimi `days` giorni.
 * @returns {{ note: string, amountCents: number, categoryId: string, count: number }[]}
 */
export function frequentExpenses(transactions, refDate, { days = 60, max = 3, minCount = 2 } = {}) {
  const groups = new Map();
  for (const t of recentExpenses(transactions, refDate, days)) {
    const n = norm(t.note);
    const key = `${n}|${t.categoryId || ""}|${n ? "" : t.amountCents}`;
    const g = groups.get(key) || { last: t, count: 0, amounts: new Map() };
    g.count += 1;
    if (newer(t, g.last) >= 0) g.last = t;
    const a = g.amounts.get(t.amountCents) || { n: 0, last: t };
    a.n += 1;
    if (newer(t, a.last) >= 0) a.last = t;
    g.amounts.set(t.amountCents, a);
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.count >= minCount)
    .sort((a, b) => b.count - a.count || newer(b.last, a.last))
    .slice(0, max)
    .map(({ last, count, amounts }) => {
      const [amountCents] = [...amounts].sort((x, y) => y[1].n - x[1].n || newer(y[1].last, x[1].last))[0];
      return { note: (last.note || "").trim(), amountCents, categoryId: last.categoryId, count };
    });
}

/**
 * Categorie ordinate per uso negli ultimi `days` giorni (a parità, la più recente prima);
 * quelle mai usate restano in fondo nell'ordine originale.
 * @returns {string[]} id delle categorie
 */
export function categoriesByUse(categoryIds, transactions, refDate, { days = 60 } = {}) {
  const stats = new Map();
  for (const t of recentExpenses(transactions, refDate, days)) {
    const s = stats.get(t.categoryId) || { count: 0, last: t };
    s.count += 1;
    if (newer(t, s.last) > 0) s.last = t;
    stats.set(t.categoryId, s);
  }
  return categoryIds
    .map((id, i) => ({ id, i, s: stats.get(id) }))
    .sort((a, b) => (b.s?.count || 0) - (a.s?.count || 0) || (a.s && b.s ? newer(b.s.last, a.s.last) : 0) || a.i - b.i)
    .map((x) => x.id);
}

/** Categoria usata l'ultima volta con questa descrizione, o null. */
export function categoryForNote(transactions, note) {
  const n = norm(note);
  if (n.length < 2) return null;
  let best = null;
  for (const t of transactions || []) {
    if (t && t.type === "expense" && !t.recurringId && t.categoryId && norm(t.note) === n && (!best || newer(t, best) > 0)) best = t;
  }
  return best ? best.categoryId : null;
}
