import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { migrate } from "../js/data/migrate.js";
import { createInitialData } from "../js/data/schema.js";
import { backupDue, daysSinceBackup, backupAgeText, snoozeUntil, backupFileName } from "../js/core/backup.js";

const NOW = new Date(2026, 10, 28, 10, 0);
const st = (o = {}) => ({ lastBackupDate: null, backupReminder: { enabled: true, snoozeUntil: null }, ...o });
const daysAgo = (n, h = 23) => new Date(2026, 10, 28 - n, h, 30).toISOString();

describe("promemoria backup (v14)", () => {
  test("la migrazione accende il promemoria senza toccare l'ultimo backup", () => {
    const old = createInitialData(); old.version = 13; delete old.settings.backupReminder; old.settings.lastBackupDate = daysAgo(3);
    const { data } = migrate(old, NOW);
    assert.deepEqual(data.settings.backupReminder, { enabled: true, snoozeUntil: null });
    assert.equal(data.settings.lastBackupDate, old.settings.lastBackupDate);
  });

  test("valori non validi tornano ai predefiniti, lo spegnimento resta", () => {
    const d = createInitialData();
    d.settings.backupReminder = { enabled: "sì", snoozeUntil: "domani" };
    assert.deepEqual(migrate(d, NOW).data.settings.backupReminder, { enabled: true, snoozeUntil: null });
    d.settings.backupReminder = { enabled: false, snoozeUntil: "2026-11-30" };
    assert.deepEqual(migrate(d, NOW).data.settings.backupReminder, { enabled: false, snoozeUntil: "2026-11-30" });
  });

  test("giorni contati sul calendario locale", () => {
    assert.equal(daysSinceBackup(st(), NOW), null);
    assert.equal(daysSinceBackup(st({ lastBackupDate: daysAgo(1, 23) }), NOW), 1);
    assert.equal(daysSinceBackup(st({ lastBackupDate: daysAgo(0, 0) }), NOW), 0);
  });

  test("scatta dopo 7 giorni, o subito se mai fatto, solo se ci sono dati", () => {
    assert.equal(backupDue(st(), true, NOW), true);
    assert.equal(backupDue(st(), false, NOW), false);
    assert.equal(backupDue(st({ lastBackupDate: daysAgo(6) }), true, NOW), false);
    assert.equal(backupDue(st({ lastBackupDate: daysAgo(7) }), true, NOW), true);
  });

  test("spento o rimandato non scatta; il rinvio vale fino al giorno dopo", () => {
    assert.equal(backupDue(st({ backupReminder: { enabled: false, snoozeUntil: null } }), true, NOW), false);
    const until = snoozeUntil(NOW);
    assert.equal(until, "2026-11-29");
    assert.equal(backupDue(st({ backupReminder: { enabled: true, snoozeUntil: until } }), true, NOW), false);
    assert.equal(backupDue(st({ backupReminder: { enabled: true, snoozeUntil: until } }), true, new Date(2026, 10, 29, 8)), true);
  });

  test("testi e nome del file", () => {
    assert.equal(backupAgeText(st(), NOW), "Ultimo backup: mai");
    assert.equal(backupAgeText(st({ lastBackupDate: daysAgo(0, 1) }), NOW), "Ultimo backup: oggi");
    assert.equal(backupAgeText(st({ lastBackupDate: daysAgo(1) }), NOW), "Ultimo backup: ieri");
    assert.equal(backupAgeText(st({ lastBackupDate: daysAgo(9) }), NOW), "Ultimo backup: 9 giorni fa");
    assert.equal(backupFileName(NOW), "finanze-backup-2026-11-28.json");
  });
});
