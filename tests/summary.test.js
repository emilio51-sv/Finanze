import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { cycleSummary, summaryToShow, spendingByCategory } from "../js/core/summary.js";
import { closeElapsedCycles } from "../js/core/budget.js";
import { migrate } from "../js/data/migrate.js";
import { richData, NOW, tx } from "./fixtures.js";

const closed = () => {
  const d = migrate(richData(), NOW).data;
  d.cycleSnapshots = closeElapsedCycles(d, NOW).snapshots;
  return d;
};

describe("riepilogo di fine ciclo", () => {
  test("numeri del ciclo e categorie in crescita", () => {
    const d = closed();
    const last = d.cycleSnapshots[2];
    const s = cycleSummary(d, last);
    assert.equal(last.startDate, "2026-10-27");
    assert.equal(s.days, 31);
    assert.equal(s.saved, 103000);
    assert.equal(s.deficit, 0);
    assert.deepEqual(s.categories.map((c) => [c.id, c.cents, c.prevCents]), [["carburante", 2000, 0]]);
    assert.deepEqual(s.rising.map((c) => c.id), ["carburante"]);
    assert.equal(s.tip.kind, "rising");
    assert.match(s.tip.text, /Benzina è cresciuta di 20,00\s€/);
  });

  test("ciclo in rosso: consiglio sulla voce più pesante", () => {
    const d = closed();
    const s = cycleSummary(d, d.cycleSnapshots[0]);
    assert.ok(s.deficit > 0);
    assert.equal(s.tip.kind, "deficit");
    assert.equal(s.prev, null);
    assert.deepEqual(s.rising, []);
  });

  test("i movimenti automatici delle spese fisse non contano", () => {
    const by = spendingByCategory([tx("a", "2026-11-01", 500), { ...tx("b", "2026-11-02", 900), recurringId: "r" }], "2026-11-01", "2026-11-30");
    assert.deepEqual(by, { svago: 500 });
  });

  test("si apre da solo una volta, solo se il ciclo si è chiuso da poco", () => {
    const d = closed();
    assert.equal(summaryToShow(d, NOW).startDate, "2026-10-27");
    d.settings.lastSummarySeen = "2026-10-27";
    assert.equal(summaryToShow(d, NOW), null);
    d.settings.lastSummarySeen = null;
    assert.equal(summaryToShow(d, new Date(2026, 11, 20)), null);
  });

  test("v7: lastSummarySeen pulito dalla migrazione", () => {
    const d = richData();
    d.version = 7;
    d.settings.lastSummarySeen = "ieri";
    assert.equal(migrate(d, NOW).data.settings.lastSummarySeen, null);
    assert.equal(migrate(richData(), NOW).data.settings.lastSummarySeen, null);
  });
});
