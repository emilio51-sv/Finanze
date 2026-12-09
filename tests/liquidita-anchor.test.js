import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { anchorLiquidity, totalLiquidity } from "../js/core/liquidita.js";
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

  test("alla chiusura del ciclo entra nella Cassa solo quello che è cambiato dopo", () => {
    const a = { ...liq, cycleStart: "2026-11-28", cycleRefCents: 95000 };
    const snap = { startDate: "2026-11-28", endDate: "2026-12-27", balanceCents: 80000, monthlySavingCents: 0 };
    const l = savingsLedger(a, [snap], [], 50000, 3);
    assert.equal(l.contoCents, 140000 - 15000);
  });
});
