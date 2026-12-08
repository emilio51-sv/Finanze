import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { frequentExpenses, categoriesByUse, categoryForNote } from "../js/core/suggest.js";

const tx = (date, amountCents, categoryId, note = "", extra = {}) => ({ type: "expense", date, amountCents, categoryId, note, createdAt: 0, ...extra });
const today = new Date(2026, 11, 8, 13);

describe("suggerimenti dallo storico", () => {
  const list = [
    tx("2026-12-08", 130, "svago", "Caffè"),
    tx("2026-12-05", 130, "svago", "caffè "),
    tx("2026-12-01", 130, "svago", "Caffè"),
    tx("2026-11-20", 6000, "benzina", "Pieno"),
    tx("2026-11-02", 6000, "benzina", "Pieno"),
    tx("2026-11-10", 1100, "svago", "Pranzo"),
    tx("2026-09-01", 1100, "svago", "Pranzo"),
    tx("2026-12-03", 25000, "auto", "Rata", { recurringId: "r1" }),
    tx("2026-12-04", 25000, "auto", "Rata", { recurringId: "r1" }),
    { type: "income", date: "2026-12-02", amountCents: 5000, note: "Rimborso" },
    { type: "income", date: "2026-12-03", amountCents: 5000, note: "Rimborso" }
  ];

  test("frequentExpenses: le più ripetute, senza fisse automatiche né entrate né storico vecchio", () => {
    assert.deepEqual(frequentExpenses(list, today), [
      { note: "Caffè", amountCents: 130, categoryId: "svago", count: 3 },
      { note: "Pieno", amountCents: 6000, categoryId: "benzina", count: 2 }
    ]);
  });

  test("frequentExpenses: stessa descrizione con importi diversi è una voce sola, con l'importo più usato", () => {
    const l = [tx("2026-12-01", 130, "svago", "Caffè"), tx("2026-12-02", 150, "svago", "Caffè"), tx("2026-12-03", 130, "svago", "Caffè"), tx("2026-12-04", 400, "svago"), tx("2026-12-05", 400, "svago")];
    assert.deepEqual(frequentExpenses(l, today), [
      { note: "Caffè", amountCents: 130, categoryId: "svago", count: 3 },
      { note: "", amountCents: 400, categoryId: "svago", count: 2 }
    ]);
  });

  test("frequentExpenses: una spesa sola non basta e i movimenti futuri non contano", () => {
    assert.deepEqual(frequentExpenses([tx("2026-12-08", 500, "svago"), tx("2026-12-20", 500, "svago")], today), []);
  });

  test("categoriesByUse: le più usate prima, le altre nell'ordine originale", () => {
    assert.deepEqual(categoriesByUse(["benzina", "auto", "svago", "salute"], list, today), ["svago", "benzina", "auto", "salute"]);
  });

  test("categoryForNote: l'ultima categoria usata con quella descrizione", () => {
    const l = [tx("2026-11-01", 900, "svago", "Pizza"), tx("2026-12-01", 900, "acquisti", "pizza")];
    assert.equal(categoryForNote(l, " PIZZA"), "acquisti");
    assert.equal(categoryForNote(l, "p"), null);
    assert.equal(categoryForNote(l, "sushi"), null);
  });
});
