import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { creditGoals, cycleStartsSince } from "../js/core/goals.js";
import { Store } from "../js/data/store.js";
import { STORAGE_KEY } from "../js/data/schema.js";
import { richData, NOW, memoryStorage } from "./fixtures.js";

const settings = { salaryDay: 27, payrollPayments: [
  { date: "2026-10-27", amountCents: 150000 }, { date: "2026-11-27", amountCents: 150000 }, { date: "2026-12-01", amountCents: 150000 }
] };
const pac = (o) => ({ id: "goal_pac", name: "PAC ETF", monthlyCents: 20000, currentCents: 90000, targetCents: 0, deadline: null, fromSaving: false, ...o });
const DEC = new Date(2026, 11, 9);

describe("saldo del piano di accumulo", () => {
  test("cresce di una quota a ogni nuovo ciclo", () => {
    const { goals, changed } = creditGoals([pac({ creditedCycle: "2026-11-27" })], settings, DEC);
    assert.equal(changed, true);
    assert.equal(goals[0].currentCents, 110000);
    assert.equal(goals[0].creditedCycle, "2026-12-01");
  });

  test("nello stesso ciclo non versa due volte", () => {
    const once = creditGoals([pac({ creditedCycle: "2026-11-27" })], settings, DEC).goals;
    const twice = creditGoals(once, settings, new Date(2026, 11, 20));
    assert.equal(twice.changed, false);
    assert.equal(twice.goals[0].currentCents, 110000);
  });

  test("app non aperta per più cicli: una quota per ciascuno", () => {
    const more = { ...settings, payrollPayments: [...settings.payrollPayments, { date: "2027-01-02", amountCents: 150000 }, { date: "2027-02-01", amountCents: 150000 }] };
    const later = new Date(2027, 1, 10);
    assert.deepEqual(cycleStartsSince(more, "2026-11-27", later), ["2027-02-01", "2027-01-02", "2026-12-01"]);
    assert.equal(creditGoals([pac({ creditedCycle: "2026-11-27" })], more, later).goals[0].currentCents, 90000 + 3 * 20000);
  });

  test("piano salvato prima della correzione: riceve la quota del ciclo in corso", () => {
    const { goals } = creditGoals([pac()], settings, DEC);
    assert.equal(goals[0].currentCents, 110000);
    assert.equal(goals[0].creditedCycle, "2026-12-01");
  });

  test("lo Store versa all'avvio e salva", () => {
    const d = richData();
    d.goals = [pac({ creditedCycle: "2026-10-27" })];
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify(d) });
    const s = new Store({ storage, now: () => NOW });
    s.closeElapsedCycles();
    assert.equal(s.data.goals[0].currentCents, 110000);
    assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).goals[0].creditedCycle, "2026-11-27");
  });
});
