import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { migrate } from "../js/data/migrate.js";
import { closeElapsedCycles, computeFinancials } from "../js/core/budget.js";
import { rebuildSnapshots, diffSnapshots, previewClosedChange, describeClosedChange, isInClosedCycle } from "../js/core/closed.js";
import { richData, NOW, tx } from "./fixtures.js";

/* Accrediti: 27/8, 26/9, 27/10, 27/11. Oggi 28/11: chiusi i cicli di agosto, settembre e ottobre. */
const closed = () => {
  const d = migrate(richData(), NOW).data;
  d.cycleSnapshots = closeElapsedCycles(d, NOW).snapshots;
  return d;
};
const snapOf = (d, start) => d.cycleSnapshots.find((s) => s.startDate === start);
const addTx = (t) => (d) => { d.transactions.unshift(t); };
const addPayment = (p) => (d) => { d.settings.payrollPayments = [...d.settings.payrollPayments, p].sort((a, b) => a.date.localeCompare(b.date)); };
const net = (fin) => fin.risparmiCents - fin.debitoCents;

describe("cicli chiusi: ricalcolo delle fotografie", () => {
  test("senza modifiche il ricalcolo coincide con le fotografie esistenti", () => {
    const d = closed();
    assert.deepEqual(diffSnapshots(d.cycleSnapshots, rebuildSnapshots(d, NOW)), []);
  });

  test("una spesa aggiunta a ottobre abbassa quel saldo e il riporto, non gli altri cicli", () => {
    const d = closed();
    const before = snapOf(d, "2026-10-27").balanceCents;
    const pv = previewClosedChange(d, addTx(tx("x1", "2026-11-10", 2500, "svago", "expense", "Cena", 99)), NOW);
    assert.equal(pv.changes.length, 1);
    assert.equal(pv.changes[0].startDate, "2026-10-27");
    assert.equal(pv.changes[0].afterCents, before - 2500);
    assert.equal(snapOf(pv.data, "2026-08-27").balanceCents, snapOf(d, "2026-08-27").balanceCents);
    assert.equal(net(computeFinancials(pv.data, NOW)) - net(computeFinancials(d, NOW)), -2500);
  });

  test("i dati originali non vengono toccati dall'anteprima", () => {
    const d = closed();
    const n = d.transactions.length;
    const snaps = JSON.stringify(d.cycleSnapshots);
    previewClosedChange(d, addTx(tx("x2", "2026-09-01", 1000, "varie", "expense", "", 1)), NOW);
    assert.equal(d.transactions.length, n);
    assert.equal(JSON.stringify(d.cycleSnapshots), snaps);
  });

  test("le regole restano quelle del ciclo: cambiare oggi fisse e risparmio non tocca i cicli chiusi", () => {
    const d = closed();
    const frozen = snapOf(d, "2026-09-26");
    d.recurring[0].amountCents = 99999;
    d.settings.monthlySavingCents = 50000;
    const again = rebuildSnapshots(d, NOW).find((s) => s.startDate === "2026-09-26");
    assert.equal(again.monthlyFixedCents, frozen.monthlyFixedCents);
    assert.equal(again.monthlyPacCents, frozen.monthlyPacCents);
    assert.equal(again.monthlySavingCents, 0);
    assert.equal(again.balanceCents, frozen.balanceCents);
  });

  test("un disavanzo nuovo in un ciclo chiuso diventa debito riportato", () => {
    const d = closed();
    const pv = previewClosedChange(d, addTx(tx("x3", "2026-11-20", 900000, "auto", "expense", "Motore", 5)), NOW);
    assert.ok(snapOf(pv.data, "2026-10-27").balanceCents < 0);
    assert.ok(computeFinancials(pv.data, NOW).debitoCents > 0);
    assert.ok(pv.debitoDelta > 0);
  });

  test("spostare un movimento fuori dal ciclo chiuso lo ricalcola", () => {
    const d = closed();
    const before = snapOf(d, "2026-09-26").balanceCents;
    const pv = previewClosedChange(d, (x) => { x.transactions.find((t) => t.id === "a3").date = "2026-11-28"; }, NOW);
    assert.equal(snapOf(pv.data, "2026-09-26").balanceCents, before + 120000);
  });

  test("un'entrata extra in un ciclo chiuso alza il saldo", () => {
    const d = closed();
    const before = snapOf(d, "2026-08-27").balanceCents;
    const pv = previewClosedChange(d, addTx(tx("x5", "2026-09-05", 5000, "lavoro", "income", "Rimborso", 1)), NOW);
    assert.equal(snapOf(pv.data, "2026-08-27").balanceCents, before + 5000);
  });

  test("le spese fisse automatiche non pesano due volte", () => {
    const d = closed();
    const pv = previewClosedChange(d, addTx({ ...tx("auto_rec_auto_2026-11-15", "2026-11-15", 25000, "auto", "expense", "Rata Auto", 1), recurringId: "rec_auto" }), NOW);
    assert.deepEqual(pv.changes, []);
  });
});

describe("cicli chiusi: stipendio con data passata", () => {
  test("uno stipendio in mezzo a un ciclo chiuso lo divide in due, con le regole di quel ciclo", () => {
    const d = migrate(richData(), NOW).data;
    d.settings.payrollPayments = d.settings.payrollPayments.filter((p) => p.date !== "2026-09-26");
    d.cycleSnapshots = closeElapsedCycles(d, NOW).snapshots;
    const long = snapOf(d, "2026-08-27");
    assert.equal(long.endDate, "2026-10-26");
    const pv = previewClosedChange(d, addPayment({ date: "2026-09-26", amountCents: 160000 }), NOW);
    const a = snapOf(pv.data, "2026-08-27"), b = snapOf(pv.data, "2026-09-26");
    assert.equal(a.endDate, "2026-09-25");
    assert.equal(b.endDate, "2026-10-26");
    assert.equal(b.monthlyFixedCents, long.monthlyFixedCents);
    assert.deepEqual(pv.changes.map((c) => c.startDate), ["2026-08-27", "2026-09-26"]);
    assert.equal(pv.changes[1].beforeCents, null);
  });

  test("lo stipendio di novembre registrato a dicembre chiude il ciclo di novembre", () => {
    const dec = new Date(2026, 11, 29, 10, 0);
    const d = migrate(richData(), dec).data;
    d.settings.payrollPayments = d.settings.payrollPayments.filter((p) => p.date !== "2026-11-27");
    d.settings.payrollPayments.push({ date: "2026-12-27", amountCents: 170000 });
    d.cycleSnapshots = closeElapsedCycles(d, dec).snapshots;
    assert.equal(snapOf(d, "2026-10-27").endDate, "2026-12-26");
    const pv = previewClosedChange(d, addPayment({ date: "2026-11-27", amountCents: 170000 }), dec);
    assert.equal(snapOf(pv.data, "2026-10-27").endDate, "2026-11-26");
    assert.equal(snapOf(pv.data, "2026-11-27").endDate, "2026-12-26");
    assert.ok(net(computeFinancials(pv.data, dec)) > net(computeFinancials(d, dec)), "lo stipendio in più migliora il riporto");
  });

  test("uno stipendio prima del primo crea un ciclo in più all'inizio", () => {
    const d = closed();
    const pv = previewClosedChange(d, addPayment({ date: "2026-07-27", amountCents: 150000 }), NOW);
    assert.equal(snapOf(pv.data, "2026-07-27").endDate, "2026-08-26");
    assert.equal(pv.changes[0].beforeCents, null);
  });

  test("uno stipendio futuro non chiude nulla", () => {
    const d = closed();
    const pv = previewClosedChange(d, addPayment({ date: "2026-12-27", amountCents: 170000 }), NOW);
    assert.deepEqual(pv.changes, []);
  });
});

describe("cicli chiusi: testi e date", () => {
  test("riconosce le date dei cicli chiusi", () => {
    const d = closed();
    assert.equal(isInClosedCycle(d, "2026-11-26", NOW), true);
    assert.equal(isInClosedCycle(d, "2026-11-27", NOW), false);
  });
  test("descrive il cambiamento in una riga", () => {
    const d = closed();
    const pv = previewClosedChange(d, addTx(tx("x4", "2026-11-10", 2500, "svago", "expense", "", 1)), NOW);
    const text = describeClosedChange(pv);
    assert.match(text, /^Ciclo 27 ott – 26 nov: saldo /);
    assert.match(text, /risparmi −25,00\s€|debito riportato \+25,00\s€/);
    assert.equal(describeClosedChange({ changes: [], risparmiDelta: 0, debitoDelta: 0 }), "");
  });
});
