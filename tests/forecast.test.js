import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { computeFinancials } from "../js/core/budget.js";
import { computeForecast, forecastHistory } from "../js/core/forecast.js";
import { toLocalDateString, addDays, parseLocalDateString } from "../js/core/dates.js";
import { tx, CATEGORIES } from "./fixtures.js";

/** Spesa di `cents` ogni giorno da `from` a `to` inclusi. */
function daily(prefix, from, to, cents) {
  const out = [];
  for (let d = parseLocalDateString(from), i = 0; toLocalDateString(d) <= to; d = addDays(d, 1), i++) out.push(tx(`${prefix}${i}`, toLocalDateString(d), cents));
  return out;
}

/** Tre cicli chiusi a 30 € al giorno, poi il ciclo corrente (27 nov – 26 dic). */
function data(current = [], { history = true } = {}) {
  return {
    settings: {
      salaryDay: 27,
      payrollPayments: [
        { date: "2026-08-27", amountCents: 200000 }, { date: "2026-09-26", amountCents: 200000 },
        { date: "2026-10-27", amountCents: 200000 }, { date: "2026-11-27", amountCents: 200000 }
      ]
    },
    categories: CATEGORIES,
    transactions: [
      ...(history ? [...daily("h1-", "2026-08-27", "2026-09-25", 3000), ...daily("h2-", "2026-09-26", "2026-10-26", 3000), ...daily("h3-", "2026-10-27", "2026-11-26", 3000)] : []),
      ...current
    ],
    recurring: [], goals: [], cycleSnapshots: []
  };
}
const at = (d, h = 9) => { const x = parseLocalDateString(d); x.setHours(h); return x; };
function forecast(d, now) {
  const fin = computeFinancials(d, now);
  return { fin, fc: computeForecast(fin, forecastHistory(d, fin.cycle), now) };
}

describe("storico per la previsione", () => {
  test("ultimi tre cicli chiusi con spese, senza quello in corso", () => {
    const d = data();
    const fin = computeFinancials(d, at("2026-12-07"));
    const h = forecastHistory(d, fin.cycle);
    assert.deepEqual(h.map((c) => [c.startDate, c.days, c.amounts.length]), [["2026-08-27", 30, 30], ["2026-09-26", 31, 31], ["2026-10-27", 31, 31]]);
  });
  test("i cicli senza spese registrate non contano", () => {
    const d = data([], { history: false });
    assert.deepEqual(forecastHistory(d, computeFinancials(d, at("2026-12-07")).cycle), []);
  });
});

describe("computeForecast", () => {
  test("un acquisto isolato conta una volta sola", () => {
    const cur = [...daily("c", "2026-11-27", "2026-12-06", 3000), tx("big", "2026-12-03", 18000, "shopping", "expense", "Scarpe")];
    const { fin, fc } = forecast(data(cur), at("2026-12-07"));
    assert.equal(fin.variableExpensesCents, 48000);
    assert.deepEqual(fc.oneOffs.map((t) => t.id), ["big"]);
    /* 480 € spesi + 30 € × 20 giorni (oggi incluso) = 1.080 €; la proiezione lineare ne darebbe 1.440 */
    assert.equal(fc.projectedExpenses, 108000);
    assert.equal(fc.rateCents, 3000);
    assert.ok(fc.lowCents <= fc.projectedExpenses && fc.projectedExpenses <= fc.highCents);
    assert.equal(fc.confidence, "solid");
  });

  test("a inizio ciclo pesa lo storico: una spesa grossa il primo giorno non esplode", () => {
    const cur = [tx("p1", "2026-11-27", 9000, "varie"), tx("p2", "2026-11-28", 2000)];
    const { fc } = forecast(data(cur), at("2026-11-28"));
    /* ritmo: 1 giorno a 90 € contro 7 "virtuali" a 30 € → 37,50 €; lineare sarebbe 1.650 € */
    assert.equal(fc.oneOffs.length, 0);
    assert.equal(fc.rateCents, 3750);
    assert.equal(fc.projectedExpenses, 11000 + (3750 - 2000) + 3750 * 28);
    assert.equal(fc.confidence, "rough");
  });

  test("senza storico il riferimento è lo spendibile del piano", () => {
    const d = data([tx("x", "2026-11-27", 3000)], { history: false });
    const { fin, fc } = forecast(d, at("2026-11-27"));
    assert.equal(fc.prior, "plan");
    assert.equal(fc.historyCycles, 0);
    assert.equal(fc.priorRateCents, Math.round(fin.budgetVariabilePianificato / fin.totalDays));
    assert.equal(fc.highCents > fc.lowCents, true);
  });

  test("stato rispetto allo spendibile", () => {
    const ok = forecast(data(daily("c", "2026-11-27", "2026-12-06", 3000)), at("2026-12-07")).fc;
    assert.equal(ok.status, "ok");
    const over = forecast(data(daily("c", "2026-11-27", "2026-12-06", 9000)), at("2026-12-07")).fc;
    assert.equal(over.status, "over");
    assert.ok(over.projectedRemainder < 0);
  });

  test("ciclo concluso: la previsione è lo speso", () => {
    const d = data(daily("c", "2026-11-27", "2026-12-26", 3000));
    const fin = computeFinancials(d, at("2026-12-26"));
    const fc = computeForecast(fin, forecastHistory(d, fin.cycle), at("2026-12-28"));
    assert.equal(fc.projectedExpenses, fin.variableExpensesCents);
    assert.equal(fc.lowCents, fc.highCents);
  });

  test("le spese fisse registrate in automatico non entrano", () => {
    const auto = { ...tx("auto1", "2026-12-01", 50000, "auto"), recurringId: "r1" };
    const a = forecast(data([...daily("c", "2026-11-27", "2026-12-06", 3000), auto]), at("2026-12-07")).fc;
    const b = forecast(data(daily("c", "2026-11-27", "2026-12-06", 3000)), at("2026-12-07")).fc;
    assert.equal(a.projectedExpenses, b.projectedExpenses);
  });
});
