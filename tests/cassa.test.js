import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { savingsLedger, baseProposal, spendFromFund, cleanMove } from "../js/core/cassa.js";
import { estimateLiquidity } from "../js/core/kpi.js";
import { isDateString } from "../js/core/dates.js";
import { isValidCents } from "../js/core/money.js";
import { migrate } from "../js/data/migrate.js";
import { NOW } from "./fixtures.js";

const snap = (startDate, endDate, balanceCents, monthlySavingCents = 15000) => ({ startDate, endDate, balanceCents, monthlySavingCents, expensesCents: 0 });
/* ogni ciclo lascia 468 € sul conto */
const SNAPS = [snap("2026-09-28", "2026-10-27", 31800), snap("2026-10-28", "2026-11-27", 31800)];
const LIQ = { cents: 46400, date: "2026-09-01" };
const LIVING = 53200;

describe("Cassa risparmi", () => {
  test("i soldi scritti riempiono il fondo fino all'obiettivo, i risparmi dei cicli chiusi entrano nella Cassa da destinare", () => {
    const l = savingsLedger(LIQ, SNAPS, [], LIVING, 3);
    assert.equal(l.fundCents, 46400);
    assert.equal(l.cassaCents, 93600);
    assert.equal(l.contoCents, 140000);
    assert.equal(l.pendingCents, 93600);
    assert.deepEqual(l.pending.map((p) => p.startDate), ["2026-09-28", "2026-10-28"]);
    assert.equal(l.missingCents, 159600 - 46400);
  });

  test("destinare: una parte al fondo, una investita, il resto resta liquido; il ciclo non è più da destinare", () => {
    const moves = [{ id: "d1", kind: "destina", date: "2026-11-28", fundCents: 30000, investCents: 10000, cycles: ["2026-10-28"] }];
    const l = savingsLedger(LIQ, SNAPS, moves, LIVING, 3);
    assert.equal(l.fundCents, 76400);
    assert.equal(l.cassaCents, 93600 - 40000);
    assert.equal(l.investedCents, 10000);
    assert.deepEqual(l.pending.map((p) => p.startDate), ["2026-09-28"]);
    assert.equal(l.contoCents, estimateLiquidity(LIQ, SNAPS, moves).cents);
  });

  test("una spesa dai risparmi prende dalla Cassa e dal fondo solo la parte confermata", () => {
    const moves = [{ id: "s1", kind: "spesa", date: "2026-12-05", amountCents: 120000, fromFundCents: 26400, note: "Vacanza" }];
    const l = savingsLedger(LIQ, SNAPS, moves, LIVING, 3);
    assert.equal(l.cassaCents, 0);
    assert.equal(l.fundCents, 20000);
    assert.equal(l.spentCents, 120000);
    assert.equal(l.pendingCents, 0);
    const before = savingsLedger(LIQ, SNAPS, [], LIVING, 3);
    assert.equal(spendFromFund(before, 120000), 26400);
    assert.equal(spendFromFund(before, 50000), 0);
  });

  test("un ciclo in rosso toglie prima dalla Cassa, poi dal fondo", () => {
    const red = [snap("2026-09-28", "2026-10-27", -80000, 0)];
    const l = savingsLedger({ cents: 200000, date: "2026-09-01" }, red, [], LIVING, 3);
    assert.equal(l.cassaCents, 0);
    assert.equal(l.fundCents, 159600 - (80000 - 40400));
  });

  test("proposta di base: prima il fondo, il resto liquido", () => {
    const l = savingsLedger(LIQ, SNAPS, [], LIVING, 3);
    assert.deepEqual(baseProposal(l, 46800), { fundCents: 46800, investCents: 0, keepCents: 0 });
    const full = savingsLedger({ cents: 200000, date: "2026-09-01" }, SNAPS, [], LIVING, 3);
    assert.deepEqual(baseProposal(full, 46800), { fundCents: 0, investCents: 0, keepCents: 46800 });
  });

  test("correggere i soldi sul conto riparte da lì: i movimenti di prima non contano più", () => {
    const moves = [{ id: "s1", kind: "spesa", date: "2026-12-05", at: 100, amountCents: 10000, fromFundCents: 0 }];
    assert.equal(savingsLedger({ cents: 300000, date: "2026-12-05", at: 200 }, SNAPS, moves, LIVING, 3).spentCents, 0);
    assert.equal(savingsLedger({ cents: 300000, date: "2026-12-05", at: 50 }, SNAPS, moves, LIVING, 3).spentCents, 10000);
  });

  test("fondo scritto a mano: il resto dei soldi sul conto va nella Cassa", () => {
    const l = savingsLedger({ cents: 140000, fundCents: 50000, date: "2026-12-09" }, SNAPS, [], LIVING, 3);
    assert.equal(l.fundCents, 50000);
    assert.equal(l.cassaCents, 90000);
    assert.equal(l.pendingCents, 0);
    assert.equal(savingsLedger({ cents: 30000, fundCents: 50000, date: "2026-12-09" }, SNAPS, [], LIVING, 3).fundCents, 30000);
    const d = migrate({ version: 19, settings: { payrollPayments: [], liquidity: { cents: 140000, fundCents: 50000, date: "2026-12-09" } } }, NOW).data;
    assert.equal(d.settings.liquidity.fundCents, 50000);
  });

  test("movimenti non validi finiscono in quarantena con la migrazione", () => {
    assert.equal(cleanMove({ id: "x", kind: "spesa", date: "2026-12-01", amountCents: -5 }, isDateString, isValidCents), null);
    const d = migrate({ version: 18, settings: { payrollPayments: [] }, savingsMoves: [{ id: "a", kind: "spesa", date: "2026-12-01", amountCents: 500, fromFundCents: 900 }, { kind: "boh" }] }, NOW).data;
    assert.equal(d.savingsMoves.length, 1);
    assert.equal(d.savingsMoves[0].fromFundCents, 500);
    assert.equal(d.quarantine.length, 1);
    assert.deepEqual(migrate({ version: 18, settings: { payrollPayments: [] } }, NOW).data.savingsMoves, []);
  });
});
