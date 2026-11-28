import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { transactionsToCsv, csvField } from "../js/core/csv.js";
import { filterTransactions } from "../js/core/budget.js";
import { tx, CATEGORIES } from "./fixtures.js";

const list = [
  tx("a", "2026-11-27", 4550, "carburante", "expense", "Pieno", 1),
  tx("b", "2026-11-28", 25000, "lavoro", "income", "Rimborso; trasferta", 2),
  { ...tx("c", "2026-11-15", 25000, "auto", "expense", "Rata Auto", 0), recurringId: "rec_auto" },
  tx("d", "2026-11-28", 123456, "shopping", "expense", "=SOMMA(A1)", 3)
];

describe("export CSV", () => {
  test("formato italiano, uscite negative, più recenti in alto", () => {
    const lines = transactionsToCsv(list, CATEGORIES).split("\r\n");
    assert.equal(lines[0], "﻿Data;Tipo;Categoria;Descrizione;Importo");
    assert.equal(lines[1], "28/11/2026;Uscita;Acquisti;'=SOMMA(A1);-1234,56");
    assert.equal(lines[2], '28/11/2026;Entrata extra;Lavoro;"Rimborso; trasferta";250,00');
    assert.equal(lines[3], "27/11/2026;Uscita;Benzina;Pieno;-45,50");
    assert.equal(lines[4], "15/11/2026;Spesa fissa;Auto;Rata Auto;-250,00");
    assert.equal(lines.length, 6);
  });

  test("campi con virgolette e formule", () => {
    assert.equal(csvField('Bar "Sole"'), '"Bar ""Sole"""');
    assert.equal(csvField("+39 333"), "'+39 333");
    assert.equal(csvField(""), "");
  });
});

describe("filtri", () => {
  test("per tipo", () => {
    assert.deepEqual(filterTransactions(list, CATEGORIES, { type: "expense" }).map((t) => t.id), ["a", "d"]);
    assert.deepEqual(filterTransactions(list, CATEGORIES, { type: "income" }).map((t) => t.id), ["b"]);
    assert.deepEqual(filterTransactions(list, CATEGORIES, { type: "auto" }).map((t) => t.id), ["c"]);
  });

  test("per importo", () => {
    assert.deepEqual(filterTransactions(list, CATEGORIES, { query: "45,50" }).map((t) => t.id), ["a"]);
    assert.deepEqual(filterTransactions(list, CATEGORIES, { query: "45,5" }).map((t) => t.id), ["a"]);
    assert.deepEqual(filterTransactions(list, CATEGORIES, { query: "250" }).map((t) => t.id), ["b", "c"]);
    assert.deepEqual(filterTransactions(list, CATEGORIES, { query: "1234.56" }).map((t) => t.id), ["d"]);
  });
});
