import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { anchorLiquidity, totalLiquidity, cycleCashCents, plannedChargesCents } from "../js/core/liquidita.js";
import { savingsLedger } from "../js/core/cassa.js";
import { computeFinancials } from "../js/core/budget.js";
import { tx, CATEGORIES } from "./fixtures.js";

const base = (transactions, liquidity) => ({
  settings: { salaryDay: 28, payrollPayments: [{ date: "2026-11-28", amountCents: 100000 }], monthlySavingCents: 0, liquidity },
  categories: CATEGORIES, transactions, recurring: [], goals: [], cycleSnapshots: [], savingsMoves: []
});
const NOW = new Date(2026, 11, 9, 19, 0);

describe("soldi sul conto scritti a ciclo iniziato", () => {
  const liq = { cents: 140000, date: "2026-12-01", at: 1000 };
  const before = [tx("a", "2026-11-30", 5000, "carburante", "expense", "", 500)];

  test("le spese e le entrate registrate dopo fanno cambiare la liquidità totale", () => {
    const after = [...before, tx("b", "2026-12-05", 20000, "svago", "expense", "", 2000), tx("c", "2026-12-06", 3000, "lavoro", "income", "", 2100)];
    for (const [list, expected] of [[before, 140000], [after, 140000 - 20000 + 3000]]) {
      const d = base(list, liq);
      const a = anchorLiquidity(d);
      assert.equal(a.cycleStart, "2026-11-28");
      const fin = computeFinancials(d, NOW);
      const l = savingsLedger(a, [], [], 50000, 3);
      assert.equal(totalLiquidity(l, fin, a, []).totalCents, expected);
    }
  });

  test("la spesa dello stesso giorno registrata prima di scrivere la cifra non si conta due volte", () => {
    const sameDay = [tx("d", "2026-12-01", 4000, "svago", "expense", "", 900)];
    const d = base(sameDay, liq);
    const a = anchorLiquidity(d);
    const l = savingsLedger(a, [], [], 50000, 3);
    assert.equal(totalLiquidity(l, computeFinancials(d, NOW), a, []).totalCents, 140000);
  });

  test("i soldi del ciclo di allora restano al ciclo e alla chiusura entra nella Cassa quello che ne è rimasto", () => {
    const a = { ...liq, cents: 140000 - 95000, cycleStart: "2026-11-28", cycleRefCents: 95000 };
    const snap = { startDate: "2026-11-28", endDate: "2026-12-27", balanceCents: 80000, monthlySavingCents: 0 };
    const l = savingsLedger(a, [snap], [], 50000, 3);
    assert.equal(l.contoCents, 140000 - 15000);
  });
});

describe("mese in corso oltre tutte le entrate", () => {
  test("il buco si copre subito con la Cassa, poi con il fondo; la liquidità totale scende di conseguenza", () => {
    const ledger = { fundCents: 100000, cassaCents: 20000, investedCents: 0 };
    const fin = { cycle: { startStr: "2026-11-28" }, baseIncome: 100000, extraIncomeCents: 0, variableExpensesCents: 150000, fixedPostedCents: 0, monthlyGoalsCents: 0 };
    const t = totalLiquidity(ledger, fin, { cents: 120000, date: "2026-11-01" }, []);
    assert.deepEqual(t.cover, { fromCassaCents: 20000, fromFundCents: 30000 });
    assert.deepEqual(t.parts.map((p) => p.cents), [70000, 0, 0]);
    assert.equal(t.totalCents, 70000);
  });

  test("finché il risparmio del mese regge, Cassa e fondo non cambiano", () => {
    const ledger = { fundCents: 100000, cassaCents: 20000, investedCents: 0 };
    const fin = { cycle: { startStr: "2026-11-28" }, baseIncome: 100000, extraIncomeCents: 0, variableExpensesCents: 90000, fixedPostedCents: 0, monthlyGoalsCents: 0 };
    const t = totalLiquidity(ledger, fin, { cents: 120000, date: "2026-11-01" }, []);
    assert.deepEqual(t.cover, { fromCassaCents: 0, fromFundCents: 0 });
    assert.equal(t.totalCents, 130000);
  });
});

describe("liquidità con i movimenti veri", () => {
  test("conta le spese fisse addebitate, non la quota mensile; obiettivi e PAC escono, il risparmio mensile resta", () => {
    const fin = { baseIncome: 100000, extraIncomeCents: 5000, variableExpensesCents: 20000, fixedPostedCents: 25000, monthlyGoalsCents: 10000, monthlyFixedCents: 30000, monthlySavingCents: 15000 };
    assert.equal(cycleCashCents(fin), 50000);
  });

  test("spese previste: le fisse ancora da addebitare entro la fine del ciclo", () => {
    const data = {
      transactions: [{ id: "auto_r1_2026-12-01", date: "2026-12-01" }],
      recurring: [
        { id: "r1", amountCents: 25000, frequency: "monthly", day: 1, active: true, autoPost: true },
        { id: "r2", amountCents: 1299, frequency: "monthly", day: 15, active: true, autoPost: true },
        { id: "r3", amountCents: 9999, frequency: "monthly", day: 20, active: false }
      ]
    };
    const fin = { cycle: { endStr: "2026-12-27" } };
    assert.equal(plannedChargesCents(data, fin, new Date(2026, 11, 9)), 1299);
  });
});

describe("spese fisse alla loro data", () => {
  test("una fissa non automatica esce dalla liquidità il giorno dell'addebito; senza data conta la quota mensile da inizio ciclo", async () => {
    const { fixedDueUnpostedCents } = await import("../js/core/recurring.js");
    const data = {
      transactions: [{ id: "auto_a_2026-12-01" }],
      recurring: [
        { id: "a", amountCents: 1000, frequency: "monthly", day: 1, active: true, autoPost: true },
        { id: "b", amountCents: 25000, frequency: "monthly", day: 5, active: true, autoPost: false },
        { id: "c", amountCents: 9900, frequency: "monthly", day: 20, active: true, autoPost: false },
        { id: "d", amountCents: 60000, frequency: "annual", day: 3, active: true, autoPost: false, startDate: null }
      ]
    };
    assert.equal(fixedDueUnpostedCents(data, "2026-11-28", "2026-12-09"), 25000 + 5000);
    assert.equal(fixedDueUnpostedCents(data, "2026-11-28", "2026-12-04"), 5000);
  });
});
