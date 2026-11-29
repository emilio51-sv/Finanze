import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { dueDatesBetween, pendingPostings, upcomingDues, nextDueDate } from "../js/core/recurring.js";
import { computeFinancials } from "../js/core/budget.js";
import { migrate } from "../js/data/migrate.js";
import { Store } from "../js/data/store.js";
import { STORAGE_KEY } from "../js/data/schema.js";
import { richData, NOW, memoryStorage } from "./fixtures.js";

const rec = (o) => ({ id: "r", name: "Netflix", amountCents: 1299, frequency: "monthly", day: 5, categoryId: "abbonamenti", active: true, autoPost: true, startDate: null, postedThrough: null, ...o });

describe("calendario degli addebiti", () => {
  test("mensile senza data di partenza, fine mese rispettata", () => {
    assert.deepEqual(dueDatesBetween(rec({}), "2026-11-01", "2027-01-31"), ["2026-11-05", "2026-12-05", "2027-01-05"]);
    assert.deepEqual(dueDatesBetween(rec({ day: 31 }), "2027-01-31", "2027-04-30"), ["2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  test("trimestrale e annuale partono dalla data indicata", () => {
    assert.deepEqual(dueDatesBetween(rec({ frequency: "quarterly", day: 3, startDate: "2026-12-03" }), "2026-11-01", "2027-07-01"), ["2026-12-03", "2027-03-03", "2027-06-03"]);
    assert.deepEqual(dueDatesBetween(rec({ frequency: "annual", day: 3, startDate: "2027-03-03" }), "2026-11-01", "2029-01-01"), ["2027-03-03", "2028-03-03"]);
    assert.deepEqual(dueDatesBetween(rec({ frequency: "annual" }), "2026-01-01", "2030-01-01"), []);
  });

  test("prossimo addebito", () => {
    assert.equal(nextDueDate(rec({}), NOW), "2026-12-05");
    assert.equal(nextDueDate(rec({ day: 28 }), NOW), "2026-11-28");
  });
});

describe("registrazione automatica", () => {
  test("crea solo gli addebiti dopo postedThrough, una volta sola", () => {
    const data = { transactions: [], recurring: [rec({ day: 20, postedThrough: "2026-10-25" })] };
    const out = pendingPostings(data, NOW);
    assert.deepEqual(out.map((t) => [t.id, t.date, t.recurringId]), [["auto_r_2026-11-20", "2026-11-20", "r"]]);
    assert.deepEqual(pendingPostings({ ...data, transactions: out }, NOW), []);
  });

  test("ignora le spese non automatiche o sospese", () => {
    const data = { transactions: [], recurring: [rec({ day: 28, autoPost: false }), rec({ id: "s", day: 28, active: false })] };
    assert.deepEqual(pendingPostings(data, NOW), []);
  });

  test("senza postedThrough parte da oggi, mai a ritroso", () => {
    const data = { transactions: [], recurring: [rec({ day: 28 }), rec({ id: "x", day: 2 })] };
    assert.deepEqual(pendingPostings(data, NOW).map((t) => t.date), ["2026-11-28"]);
  });

  test("addebiti di domani per l'avviso", () => {
    const data = { recurring: [rec({ day: 29 }), rec({ id: "y", day: 30 })] };
    assert.deepEqual(upcomingDues(data, NOW, 1).map((d) => d.date), ["2026-11-29"]);
  });

  test("i movimenti automatici non toccano il budget variabile", () => {
    const d = migrate(richData(), NOW).data;
    const before = computeFinancials(d, NOW);
    d.transactions.push({ id: "auto_rec_auto_2026-11-28", type: "expense", amountCents: 25000, categoryId: "auto", date: "2026-11-28", note: "Rata Auto", createdAt: 0, recurringId: "rec_auto" });
    const after = computeFinancials(d, NOW);
    assert.equal(after.availableCents, before.availableCents);
    assert.equal(after.variableExpensesCents, before.variableExpensesCents);
    assert.equal(after.fixedPostedCents, 25000);
  });

  test("lo store registra e avanza postedThrough", () => {
    const d = migrate(richData(), NOW).data;
    d.recurring[0].postedThrough = "2026-11-10";
    const s = new Store({ storage: memoryStorage({ [STORAGE_KEY]: JSON.stringify(d) }), now: () => NOW });
    const posted = s.postDueRecurring();
    assert.deepEqual(posted.map((t) => t.date), ["2026-11-15"]);
    assert.equal(s.data.recurring[0].postedThrough, "2026-11-28");
    assert.deepEqual(s.postDueRecurring(), []);
  });
});
