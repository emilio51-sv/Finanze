/**
 * Esportazione dei movimenti in CSV leggibile da Excel e Numeri in italiano:
 * separatore ";", virgola decimale, date gg/mm/aaaa, BOM UTF-8 per gli accenti.
 * Modulo puro.
 */
import { isAutoPosted } from "./recurring.js";

/** Un campo CSV: virgolette quando servono e niente formule (=, +, -, @ all'inizio di un testo). */
export function csvField(value) {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const itDate = (ymd) => { const [y, m, d] = ymd.split("-"); return `${d}/${m}/${y}`; };
/** Centesimi → "−12,50" con il segno ASCII, che i fogli di calcolo riconoscono come numero. */
const itAmount = (cents) => `${cents < 0 ? "-" : ""}${Math.floor(Math.abs(cents) / 100)},${String(Math.abs(cents) % 100).padStart(2, "0")}`;

export const CSV_HEADER = ["Data", "Tipo", "Categoria", "Descrizione", "Importo"];

/** Movimenti (dal più recente) in testo CSV; le uscite sono negative. */
export function transactionsToCsv(transactions, categories) {
  const name = (id) => (categories.find((c) => c.id === id) || { nome: "" }).nome;
  const rows = [...transactions]
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0))
    .map((t) => [
      itDate(t.date),
      t.type === "income" ? "Entrata extra" : isAutoPosted(t) ? "Spesa fissa" : "Uscita",
      csvField(t.type === "income" ? "" : name(t.categoryId)),
      csvField(t.note || ""),
      itAmount(t.type === "income" ? t.amountCents : -t.amountCents)
    ].join(";"));
  return "﻿" + [CSV_HEADER.join(";"), ...rows].join("\r\n") + "\r\n";
}
