import { test } from "node:test";
import assert from "node:assert/strict";
import { cumulativeSavings } from "../js/core/summary.js";

const snap = (startDate, endDate, balanceCents, monthlySavingCents = 0) => ({ startDate, endDate, balanceCents, monthlySavingCents });

test("somma il risparmio tenuto nei cicli chiusi e gli avanzi", () => {
  const snaps = [snap("2026-08-27", "2026-09-25", 5000, 30000), snap("2026-09-26", "2026-10-26", -10000, 30000), snap("2026-10-27", "2026-11-26", 0, 0)];
  const r = cumulativeSavings(snaps, "2026-11-27", 5000);
  assert.deepEqual(r, { totalCents: 30000 + 20000 + 5000, savingCents: 50000, surplusCents: 5000, cycles: 3 });
});

test("ignora il ciclo in corso e gli avanzi negativi", () => {
  const snaps = [snap("2026-11-27", "2026-12-26", 9000, 30000)];
  assert.deepEqual(cumulativeSavings(snaps, "2026-11-27", -100), { totalCents: 0, savingCents: 0, surplusCents: 0, cycles: 0 });
  assert.equal(cumulativeSavings(undefined, "2026-11-27", 0).totalCents, 0);
});
