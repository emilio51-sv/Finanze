import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { computeFinancials, categoryBudgets, crossedLimit, limitStatus } from "../js/core/budget.js";
import { migrate } from "../js/data/migrate.js";
import { Store } from "../js/data/store.js";
import { STORAGE_KEY } from "../js/data/schema.js";
import { richData, NOW, memoryStorage } from "./fixtures.js";

describe("budget per categoria", () => {
  test("solo le categorie con un limite, con percentuale e stato", () => {
    const d = migrate(richData(), NOW).data;
    d.categories.find((c) => c.id === "carburante").limitCents = 5000;
    d.categories.find((c) => c.id === "svago").limitCents = 15000;
    const rows = categoryBudgets(computeFinancials(d, NOW), d.categories);
    assert.deepEqual(rows.map((r) => [r.category.id, r.cents, r.pct, r.status]), [["carburante", 4550, 91, "warn"], ["svago", 1290, 9, "ok"]]);
  });

  test("stati e soglie attraversate", () => {
    assert.equal(limitStatus(11999, 15000), "ok");
    assert.equal(limitStatus(12000, 15000), "warn");
    assert.equal(limitStatus(15001, 15000), "over");
    assert.equal(crossedLimit(10000, 12500, 15000), 80);
    assert.equal(crossedLimit(12500, 13000, 15000), null);
    assert.equal(crossedLimit(14000, 16000, 15000), 100);
    assert.equal(crossedLimit(10000, 16000, 15000), 100);
    assert.equal(crossedLimit(16000, 17000, 15000), null);
    assert.equal(crossedLimit(0, 5000, null), null);
  });

  test("v9: limiti aggiunti, ripuliti e salvati dallo store", () => {
    const { data } = migrate(richData(), NOW);
    assert.ok(data.categories.every((c) => c.limitCents === null));
    const d = { ...data, categories: data.categories.map((c, i) => ({ ...c, limitCents: i ? -5 : 15000 })) };
    const again = migrate(d, NOW).data;
    assert.deepEqual(again.categories.map((c) => c.limitCents).slice(0, 2), [15000, null]);
    const s = new Store({ storage: memoryStorage({ [STORAGE_KEY]: JSON.stringify(data) }), now: () => NOW });
    s.setCategoryLimit("svago", 15000);
    assert.equal(s.data.categories.find((c) => c.id === "svago").limitCents, 15000);
    s.setCategoryLimit("svago", 0);
    assert.equal(s.data.categories.find((c) => c.id === "svago").limitCents, null);
  });
});
