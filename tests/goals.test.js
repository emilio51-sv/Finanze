import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { goalPlan, cyclesUntil } from "../js/core/goals.js";
import { migrate } from "../js/data/migrate.js";
import { richData, NOW } from "./fixtures.js";

const g = (o) => ({ id: "v", name: "Vacanza", targetCents: 80000, currentCents: 0, monthlyCents: 0, deadline: null, ...o });

describe("obiettivi di risparmio", () => {
  test("cicli fino alla scadenza", () => {
    assert.equal(cyclesUntil(NOW, "2027-06-30"), 8);
    assert.equal(cyclesUntil(NOW, "2027-06-01"), 7);
    assert.equal(cyclesUntil(NOW, "2026-11-30"), 1);
  });

  test("vacanza 800 € entro giugno: 100 € a ciclo", () => {
    const p = goalPlan(g({ deadline: "2027-06-30" }), NOW);
    assert.deepEqual([p.status, p.missingCents, p.neededCents, p.cyclesLeft], ["behind", 80000, 10000, 8]);
    assert.equal(goalPlan(g({ deadline: "2027-06-30", monthlyCents: 10000 }), NOW).status, "on-track");
  });

  test("data di arrivo con la quota attuale", () => {
    assert.equal(goalPlan(g({ monthlyCents: 20000 }), NOW).finishDate, "2027-02-28");
  });

  test("raggiunto, scaduto, senza obiettivo", () => {
    assert.equal(goalPlan(g({ currentCents: 90000 }), NOW).status, "done");
    assert.equal(goalPlan(g({ deadline: "2026-10-01" }), NOW).status, "late");
    assert.equal(goalPlan(g({ targetCents: 0 }), NOW).status, "none");
  });

  test("v8: deadline aggiunta e ripulita", () => {
    assert.equal(migrate(richData(), NOW).data.goals[0].deadline, null);
    const d = richData();
    d.version = 8;
    d.goals[0].deadline = "giugno";
    assert.equal(migrate(d, NOW).data.goals[0].deadline, null);
    d.goals[0].deadline = "2027-06-30";
    assert.equal(migrate(d, NOW).data.goals[0].deadline, "2027-06-30");
  });
});
