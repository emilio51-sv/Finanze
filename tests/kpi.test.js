import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  cycleSavingRate, savingRateSummary, cycleTrend, monthlyLivingCostCents, emergencyFund,
  netWorthSummary, netWorthTotal, netWorthId
} from "../js/core/kpi.js";
import { migrate } from "../js/data/migrate.js";
import { SCHEMA_VERSION } from "../js/data/schema.js";
import { NOW } from "./fixtures.js";

const snap = (startDate, endDate, salaryCents, expensesCents, monthlyPacCents, balanceCents, otherIncomeCents = 0) =>
  ({ startDate, endDate, salaryCents, otherIncomeCents, expensesCents, monthlyFixedCents: 25000, monthlyPacCents, balanceCents });

const SNAPS = [
  snap("2026-08-27", "2026-09-25", 200000, 120000, 40000, 15000),
  snap("2026-09-26", "2026-10-26", 200000, 150000, 40000, -15000),
  snap("2026-10-27", "2026-11-26", 200000, 90000, 40000, 45000, 10000)
];

describe("tasso di risparmio", () => {
  test("accantonato più saldo, diviso le entrate", () => {
    assert.deepEqual(cycleSavingRate(SNAPS[0]), { incomeCents: 200000, savedCents: 55000, rate: 0.275 });
    assert.equal(cycleSavingRate(SNAPS[1]).savedCents, 25000);
    assert.equal(cycleSavingRate({ ...SNAPS[0], salaryCents: 0 }), null);
  });

  test("media pesata sugli ultimi tre cicli e quota già accantonata nel ciclo in corso", () => {
    const r = savingRateSummary(SNAPS, { baseIncome: 200000, extraIncomeCents: 0, monthlyPacCents: 40000 });
    assert.equal(r.cycles, 3);
    assert.equal(r.avg, (55000 + 25000 + 85000) / 610000);
    assert.equal(r.planned, 0.2);
  });

  test("senza cicli chiusi la media manca", () => {
    const r = savingRateSummary([], { baseIncome: 0, extraIncomeCents: 0, monthlyPacCents: 40000 });
    assert.equal(r.avg, null);
    assert.equal(r.planned, null);
  });
});

describe("andamento dei cicli", () => {
  test("spese, media mobile su tre cicli e tasso, dal più vecchio", () => {
    const t = cycleTrend([SNAPS[2], SNAPS[0], SNAPS[1]]);
    assert.deepEqual(t.map((r) => r.startDate), ["2026-08-27", "2026-09-26", "2026-10-27"]);
    assert.deepEqual(t.map((r) => r.avgExpensesCents), [120000, 135000, 120000]);
    assert.equal(t[2].rate, 85000 / 210000);
  });

  test("tiene solo gli ultimi n", () => {
    assert.equal(cycleTrend(SNAPS, 2).length, 2);
  });
});

describe("fondo di emergenza", () => {
  test("mese tipo: fisse più media delle variabili", () => {
    assert.deepEqual(monthlyLivingCostCents(SNAPS, { monthlyFixedCents: 25000 }), { cents: 145000, fromCycles: 3 });
    assert.deepEqual(monthlyLivingCostCents([], { monthlyFixedCents: 25000, budgetVariabilePianificato: 100000 }), { cents: 125000, fromCycles: 0 });
  });

  test("mesi coperti e stato", () => {
    assert.equal(emergencyFund(290000, 145000).status, "low");
    assert.equal(emergencyFund(290000, 145000).months, 2);
    assert.equal(emergencyFund(290000, 145000).missingCents, 145000);
    assert.equal(emergencyFund(435000, 145000).status, "ok");
    assert.equal(emergencyFund(870000, 145000).status, "good");
    assert.equal(emergencyFund(100, 0), null);
  });
});

describe("patrimonio", () => {
  const list = [
    { id: "nw_2026-11", date: "2026-11-03", liquidityCents: 500000, investmentsCents: 300000, pensionCents: 200000, otherCents: 0, debtCents: 100000 },
    { id: "nw_2026-12", date: "2026-12-02", liquidityCents: 560000, investmentsCents: 320000, pensionCents: 210000, otherCents: 0, debtCents: 90000 }
  ];
  test("totale, variazione e voce da aggiornare", () => {
    assert.equal(netWorthTotal(list[0]), 900000);
    const s = netWorthSummary([list[1], list[0]], "2026-12-08");
    assert.equal(s.totalCents, 1000000);
    assert.equal(s.changeCents, 100000);
    assert.equal(s.stale, false);
    assert.equal(netWorthSummary(list, "2027-01-10").stale, true);
    assert.equal(netWorthSummary([], "2026-12-08"), null);
    assert.equal(netWorthSummary([list[0]], "2026-12-08").changeCents, null);
  });
  test("un aggiornamento nello stesso mese sostituisce il precedente", () => {
    assert.equal(netWorthId("2026-12-08"), "nw_2026-12");
  });

  test("migrazione: patrimonio vuoto, voci non valide in quarantena", () => {
    const d = migrate({ version: 15, settings: { payrollPayments: [] }, netWorth: [list[0], { date: "x" }, { date: "2026-10-01", liquidityCents: -5 }] }, NOW).data;
    assert.equal(d.version, SCHEMA_VERSION);
    assert.equal(d.netWorth.length, 1);
    assert.equal(d.quarantine.filter((q) => q.kind === "netWorth").length, 2);
    assert.deepEqual(migrate({ version: 15, settings: { payrollPayments: [] } }, NOW).data.netWorth, []);
  });
});
