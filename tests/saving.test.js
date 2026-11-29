import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { migrate } from "../js/data/migrate.js";
import { computeFinancials, getSavingSplit, getMonthlyPacCents } from "../js/core/budget.js";
import { savingCheck, cycleSummary } from "../js/core/summary.js";
import { richData, NOW } from "./fixtures.js";

const load = (mut = (d) => d) => migrate(mut(richData()), NOW).data;

describe("risparmio mensile: migrazione v12", () => {
  test("i dati esistenti partono senza risparmio e con gli obiettivi a parte", () => {
    const d = load();
    assert.equal(d.settings.monthlySavingCents, 0);
    assert.ok(d.goals.every((g) => g.fromSaving === false));
  });
  test("valori non validi tornano ai predefiniti", () => {
    const d = load((x) => { x.settings.monthlySavingCents = -5; x.goals[0].fromSaving = "sì"; return x; });
    assert.equal(d.settings.monthlySavingCents, 0);
    assert.equal(d.goals[0].fromSaving, false);
  });
  test("un risparmio impostato sopravvive al ricaricamento", () => {
    const once = load();
    once.settings.monthlySavingCents = 30000;
    once.goals[0].fromSaving = true;
    const again = migrate(JSON.parse(JSON.stringify(once)), NOW).data;
    assert.equal(again.settings.monthlySavingCents, 30000);
    assert.equal(again.goals[0].fromSaving, true);
  });
});

describe("risparmio mensile: calcolo", () => {
  test("senza risparmio il totale accantonato resta quello degli obiettivi", () => {
    const d = load();
    assert.equal(getMonthlyPacCents(d), 20000);
    assert.deepEqual(getSavingSplit(d), { savingCents: 0, goalsCents: 20000, fromSavingCents: 0, freeSavingCents: 0, exceedsCents: 0 });
  });
  test("il risparmio si somma agli obiettivi separati e abbassa lo spendibile", () => {
    const d = load();
    const free = (f) => f.budgetVariabilePianificato + f.debitoCents;
    const before = free(computeFinancials(d, NOW));
    d.settings.monthlySavingCents = 30000;
    const fin = computeFinancials(d, NOW);
    assert.equal(fin.monthlySavingCents, 30000);
    assert.equal(fin.monthlyGoalsCents, 20000);
    assert.equal(fin.monthlyPacCents, 50000);
    assert.equal(free(fin), before - 30000);
  });
  test("un obiettivo alimentato dal risparmio non si aggiunge", () => {
    const d = load();
    d.settings.monthlySavingCents = 30000;
    d.goals[0].fromSaving = true;
    const s = getSavingSplit(d);
    assert.equal(s.savingCents, 30000);
    assert.equal(s.goalsCents, 0);
    assert.equal(s.freeSavingCents, 10000);
    assert.equal(getMonthlyPacCents(d), 30000);
  });
  test("se gli obiettivi collegati chiedono più del risparmio si accantona la cifra più alta", () => {
    const d = load();
    d.settings.monthlySavingCents = 15000;
    d.goals[0].fromSaving = true;
    const s = getSavingSplit(d);
    assert.equal(s.savingCents, 20000);
    assert.equal(s.exceedsCents, 5000);
  });
});

describe("risparmio mensile: riepilogo di fine ciclo", () => {
  const snap = (balanceCents, monthlySavingCents) => ({ startDate: "2026-10-27", endDate: "2026-11-26", salaryCents: 170000, otherIncomeCents: 0, expensesCents: 50000, monthlyFixedCents: 0, monthlyPacCents: monthlySavingCents || 0, monthlySavingCents, balanceCents });
  test("rispettato se il ciclo non chiude in rosso", () => {
    assert.deepEqual(savingCheck(snap(1000, 30000)), { targetCents: 30000, keptCents: 30000, respected: true });
  });
  test("il disavanzo si mangia il risparmio", () => {
    assert.deepEqual(savingCheck(snap(-12000, 30000)), { targetCents: 30000, keptCents: 18000, respected: false });
    assert.equal(savingCheck(snap(-40000, 30000)).keptCents, 0);
  });
  test("niente verifica per i cicli senza risparmio, anche le vecchie fotografie", () => {
    assert.equal(savingCheck(snap(1000, 0)), null);
    assert.equal(savingCheck(snap(1000, undefined)), null);
    assert.equal(cycleSummary(load(), snap(1000, undefined)).saving, null);
  });
});
