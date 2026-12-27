import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../js/data/store.js";
import { migrate } from "../js/data/migrate.js";
import { computeFinancials } from "../js/core/budget.js";
import { savingsLedger } from "../js/core/cassa.js";
import { totalLiquidity } from "../js/core/liquidita.js";
import { rebuildSnapshots } from "../js/core/closed.js";
import { buildAiContext } from "../js/core/assistant.js";
import { salariesBefore, taxDue, taxReserveCents, taxSavedCents, openTaxes, paidTaxes } from "../js/core/taxes.js";

/** Archivio in memoria con uno stipendio di 2.000 € il 27 novembre e 5.000 € in Cassa. */
function store() {
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k), get length() { return map.size; }, key: (i) => [...map.keys()][i] };
  let now = new Date(2026, 10, 28, 12);
  const s = new Store({ storage, now: () => now });
  s.go = (...d) => { now = new Date(...d, 12); };
  s.salary = (date, cents = 200000) => { s.upsertPayrollPayment({ date, amountCents: cents }); s.closeElapsedCycles(); };
  s.salary("2026-11-27");
  s.setSetting("liquidity", { cents: 500000, date: "2026-11-27", at: 0 });
  s.fin = () => computeFinancials(s.data, now);
  s.liq = () => totalLiquidity(savingsLedger(s.data.settings.liquidity, s.data.cycleSnapshots, s.data.savingsMoves), s.fin(), s.data.settings.liquidity, s.data.goals, taxReserveCents(s.data.taxes));
  s.part = (k) => (s.liq().parts.find((p) => p.key === k) || { cents: 0 }).cents;
  return s;
}
const tax = (over = {}) => ({ id: "tax_1", name: "Bollo", amountCents: 60000, dueDate: "2027-05-27", setAside: true, ...over });

describe("tasse: quote", () => {
  test("gli stipendi utili sono quelli prima della scadenza, compreso il ciclo in corso", () => {
    const start = new Date(2026, 10, 27);
    assert.equal(salariesBefore(start, "2027-05-27"), 6);
    assert.equal(salariesBefore(start, "2027-05-28"), 7);
    assert.equal(salariesBefore(start, "2026-12-16"), 1);
    assert.equal(salariesBefore(start, "2026-10-01"), 1, "già scaduta: tutto subito");
  });

  test("senza accantonamento lo spendibile non cambia", () => {
    const s = store();
    s.saveTax(tax({ setAside: false }));
    assert.equal(s.fin().availableCents, 200000);
    assert.equal(s.liq().totalCents, 700000);
  });

  test("600 € in 6 stipendi: 100 € in meno nel ciclo, ma i soldi restano sul conto", () => {
    const s = store();
    s.saveTax(tax());
    assert.equal(s.fin().availableCents, 190000);
    assert.equal(s.fin().budgetVariabilePianificato, 190000);
    assert.equal(s.part("tasse"), 10000);
    assert.equal(s.liq().totalCents, 700000);
    assert.equal(s.liq().freeCents, 690000);
  });

  test("una quota sola per ciclo, una nuova a ogni stipendio, somma esatta alla scadenza", () => {
    const s = store();
    s.saveTax(tax({ amountCents: 100001 }));
    s.creditTaxes(); s.creditTaxes();
    assert.equal(s.data.taxes[0].contributions.length, 1);
    for (const [y, m] of [[2026, 11], [2027, 0], [2027, 1], [2027, 2], [2027, 3]]) {
      s.go(y, m, 27);
      s.salary(`${y}-${String(m + 1).padStart(2, "0")}-27`);
    }
    assert.equal(s.data.taxes[0].contributions.length, 6);
    assert.equal(taxSavedCents(s.data.taxes[0]), 100001);
  });

  test("cambiare importo o spegnere l'accantonamento ricalcola solo il ciclo in corso", () => {
    const s = store();
    s.saveTax(tax());
    s.saveTax(tax({ amountCents: 120000 }));
    assert.equal(s.fin().monthlyTaxCents, 20000);
    s.go(2026, 11, 27); s.salary("2026-12-27");
    s.saveTax(tax({ amountCents: 120000, setAside: false }));
    assert.equal(s.fin().monthlyTaxCents, 0);
    assert.equal(taxSavedCents(s.data.taxes[0]), 20000);
  });

  test("senza stipendio registrato non si mette da parte nulla; parte col primo stipendio", () => {
    const s = store();
    s.data.settings.payrollPayments = [];
    s.saveTax(tax());
    assert.equal(s.data.taxes[0].contributions.length, 0);
    s.salary("2026-11-27");
    assert.equal(s.fin().monthlyTaxCents, 10000);
  });

  test("ciclo chiuso: la quota resta fuori dall'avanzo, la Cassa non la conta, il ricalcolo dà lo stesso saldo", () => {
    const s = store();
    s.saveTax(tax());
    s.go(2026, 11, 27); s.salary("2026-12-27");
    assert.equal(s.data.cycleSnapshots[0].balanceCents, 190000);
    assert.equal(s.data.cycleSnapshots[0].monthlyTaxCents, 10000);
    assert.equal(s.part("cassa"), 690000);
    assert.equal(s.part("tasse"), 20000);
    assert.equal(s.liq().totalCents, 900000);
    assert.equal(rebuildSnapshots(s.data, new Date(2026, 11, 28))[0].balanceCents, 190000);
  });
});

describe("tasse: pagamento", () => {
  /** Tassa da 600 € con 200 € già da parte, nel secondo ciclo. */
  const ready = () => { const s = store(); s.saveTax(tax()); s.go(2026, 11, 27); s.salary("2026-12-27"); return s; };

  test("dal ciclo: solo la parte che manca diventa una spesa, il conto cala dell'importo pagato", () => {
    const s = ready();
    const free = s.fin().availableCents, total = s.liq().totalCents;
    s.payTax("tax_1", { amountCents: 60000, date: "2026-12-27", source: "ciclo" });
    assert.equal(s.data.transactions[0].amountCents, 40000);
    assert.equal(s.fin().availableCents, free - 40000);
    assert.equal(s.liq().totalCents, total - 60000);
    assert.equal(openTaxes(s.data.taxes).length, 0);
    assert.equal(paidTaxes(s.data.taxes).length, 1);
    s.creditTaxes();
    assert.equal(s.data.taxes[0].contributions.length, 2, "una tassa pagata non accantona più");
  });

  test("dalla Cassa: lo spendibile non cambia", () => {
    const s = ready();
    const free = s.fin().availableCents, total = s.liq().totalCents, cassa = s.part("cassa");
    s.payTax("tax_1", { amountCents: 60000, date: "2026-12-27", source: "cassa" });
    assert.equal(s.fin().availableCents, free);
    assert.equal(s.part("cassa"), cassa - 40000);
    assert.equal(s.liq().totalCents, total - 60000);
  });

  test("pagata meno di quanto era da parte: l'avanzo passa in Cassa", () => {
    const s = ready();
    const total = s.liq().totalCents, cassa = s.part("cassa");
    s.payTax("tax_1", { amountCents: 15000, date: "2026-12-27", source: "ciclo" });
    assert.equal(s.data.transactions.length, 0);
    assert.equal(s.part("cassa"), cassa + 5000);
    assert.equal(s.liq().totalCents, total - 15000);
  });

  test("annullare rimette tutto com'era, anche dal movimento della Cassa", () => {
    for (const p of [{ amountCents: 60000, source: "ciclo" }, { amountCents: 60000, source: "cassa" }, { amountCents: 15000, source: "ciclo" }]) {
      const s = ready();
      const before = JSON.stringify(s.data);
      s.payTax("tax_1", { ...p, date: "2026-12-27" });
      s.undoTaxPayment("tax_1");
      assert.equal(JSON.stringify(s.data), before);
    }
    const s = ready();
    s.payTax("tax_1", { amountCents: 60000, source: "cassa", date: "2026-12-27" });
    assert.ok(s.undoTaxMove(s.data.savingsMoves[0].id));
    assert.equal(s.data.taxes[0].paid, null);
    assert.equal(s.data.savingsMoves.length, 0);
  });

  test("eliminare: il ciclo in corso torna spendibile, i cicli chiusi passano in Cassa, il totale non cambia", () => {
    const s = ready();
    const free = s.fin().availableCents, total = s.liq().totalCents, cassa = s.part("cassa");
    const before = s.removeTax("tax_1");
    assert.equal(s.fin().availableCents, free + 10000);
    assert.equal(s.part("cassa"), cassa + 10000);
    assert.equal(s.liq().totalCents, total);
    assert.equal(openTaxes(s.data.taxes).length, 0);
    assert.equal(rebuildSnapshots(s.data, new Date(2026, 11, 28))[0].balanceCents, 190000);
    s.restoreTax(before);
    assert.equal(s.fin().availableCents, free);
    assert.equal(s.part("cassa"), cassa);
    s.removeTax("tax_1");
    assert.ok(s.undoTaxMove(s.data.savingsMoves[0].id));
    assert.equal(s.fin().availableCents, free);
    assert.equal(s.part("tasse"), 20000);
  });
});

describe("tasse: avvisi, dati e backup", () => {
  test("avviso da 14 giorni prima, poi scaduta", () => {
    const at = (d) => taxDue(tax({ dueDate: "2026-12-16" }), new Date(2026, 11, d, 23));
    assert.equal(at(1).status, "ok");
    assert.deepEqual(at(2), { days: 14, status: "warn" });
    assert.deepEqual(at(16), { days: 0, status: "warn" });
    assert.deepEqual(at(17), { days: -1, status: "over" });
  });

  test("un backup della versione 21 si importa senza tasse e con gli stessi numeri", () => {
    const s = store();
    const { taxes, ...old } = JSON.parse(JSON.stringify(s.data));
    const r = Store.prepareImport(JSON.stringify({ ...old, version: 21 }), new Date(2026, 10, 28));
    assert.ok(r.ok);
    assert.deepEqual(r.data.taxes, []);
    assert.equal(computeFinancials(r.data, new Date(2026, 10, 28)).availableCents, 200000);
  });

  test("esporta e reimporta: tasse, quote, pagamenti e avanzi restano uguali; una tassa rotta va in quarantena", () => {
    const s = store();
    s.saveTax(tax()); s.saveTax(tax({ id: "tax_2", name: "IMU" })); s.saveTax(tax({ id: "tax_3" }));
    s.go(2026, 11, 27); s.salary("2026-12-27");
    s.payTax("tax_2", { amountCents: 100, date: "2026-12-27", source: "ciclo" });
    s.removeTax("tax_3");
    const d = JSON.parse(s.exportJson());
    const r = Store.prepareImport(JSON.stringify(d), new Date(2026, 11, 28));
    assert.deepEqual(r.data.taxes, s.data.taxes);
    assert.deepEqual(r.data.savingsMoves, s.data.savingsMoves);
    d.taxes.push({ id: "x", name: "Rotta", amountCents: -1, dueDate: "boh" });
    const bad = migrate(d, new Date(2026, 11, 28));
    assert.equal(bad.rejected, 1);
    assert.equal(bad.data.taxes.length, 3);
  });

  test("l'assistente vede tasse e quota del ciclo", () => {
    const s = store();
    s.saveTax(tax());
    const c = buildAiContext(s.data, new Date(2026, 10, 28));
    assert.equal(c.ciclo.tasse_mese, 100);
    assert.deepEqual(c.tasse_da_pagare, [{ nome: "Bollo", importo: 600, scadenza: "2027-05-27", importo_stimato: false, gia_messo_da_parte: 100 }]);
  });
});
