import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { chooseSource, openStorage, REV_KEY } from "../js/data/persist.js";
import { STORAGE_KEY, PREMIGRATION_PREFIX } from "../js/data/schema.js";
import { Store } from "../js/data/store.js";
import { richData, NOW, memoryStorage } from "./fixtures.js";

const M = (o) => new Map(Object.entries(o));

/** IndexedDB finto: una mappa, con la possibilità di far fallire letture o scritture. */
function fakeIdb(initial = {}, { failWrite = false, corrupt = false } = {}) {
  const m = new Map(Object.entries(initial));
  return {
    m,
    async readAll() { return new Map(m); },
    async write(ops) {
      if (failWrite) throw new Error("QuotaExceededError");
      for (const [k, v] of ops) { if (v === null) m.delete(k); else m.set(k, corrupt ? v.slice(1) : v); }
    }
  };
}

describe("archivio: quale copia vince all'avvio", () => {
  test("primo avvio dopo l'aggiornamento: i dati di localStorage passano a IndexedDB", () => {
    assert.equal(chooseSource(M({ [STORAGE_KEY]: "a" }), M({})), "local");
    assert.equal(chooseSource(M({ finanze_pwa_data_v1: "a" }), M({})), "local");
  });
  test("app nuova senza dati: IndexedDB", () => assert.equal(chooseSource(M({}), M({})), "idb"));
  test("copie uguali: IndexedDB", () => assert.equal(chooseSource(M({ [STORAGE_KEY]: "a", [REV_KEY]: "3" }), M({ [STORAGE_KEY]: "a", [REV_KEY]: "3" })), "idb"));
  test("copia di riserva rimasta indietro: IndexedDB", () =>
    assert.equal(chooseSource(M({ [STORAGE_KEY]: "a", [REV_KEY]: "2" }), M({ [STORAGE_KEY]: "b", [REV_KEY]: "5" })), "idb"));
  test("avvio senza IndexedDB ha salvato dopo: localStorage", () =>
    assert.equal(chooseSource(M({ [STORAGE_KEY]: "b", [REV_KEY]: "6" }), M({ [STORAGE_KEY]: "a", [REV_KEY]: "5" })), "local"));
  test("una versione precedente dell'app ha scritto localStorage: localStorage", () =>
    assert.equal(chooseSource(M({ [STORAGE_KEY]: "b", [REV_KEY]: "5" }), M({ [STORAGE_KEY]: "a", [REV_KEY]: "5" })), "local"));
});

describe("archivio: migrazione da localStorage", () => {
  test("copia tutto, verifica, conserva una copia fissa e lascia intatto localStorage", async () => {
    const raw = JSON.stringify(richData());
    const local = memoryStorage({ [STORAGE_KEY]: raw, altro_sito: "x" });
    const idb = fakeIdb();
    const storage = await openStorage({ local, backend: idb });
    assert.equal(storage.idb, idb, "usa IndexedDB");
    assert.equal(idb.m.get(STORAGE_KEY), raw);
    assert.equal(idb.m.get(PREMIGRATION_PREFIX + "idb"), raw, "copia fissa dei dati com'erano");
    assert.equal(idb.m.has("altro_sito"), false, "solo le chiavi dell'app");
    assert.equal(local.getItem(STORAGE_KEY), raw, "localStorage non viene toccato");
    const s = new Store({ storage, now: () => NOW });
    assert.equal(s.data.transactions.length, 9);
  });

  test("scritture: memoria subito, IndexedDB e localStorage dopo flush", async () => {
    const local = memoryStorage({ [STORAGE_KEY]: JSON.stringify(richData()) });
    const idb = fakeIdb();
    const storage = await openStorage({ local, backend: idb });
    const s = new Store({ storage, now: () => NOW });
    s.setSetting("quickMode", true);
    s.setSetting("maskAmounts", true);
    await s.flush();
    assert.equal(JSON.parse(idb.m.get(STORAGE_KEY)).settings.maskAmounts, true);
    assert.equal(idb.m.get(STORAGE_KEY), local.getItem(STORAGE_KEY), "la copia di riserva è uguale");
    assert.equal(idb.m.get(REV_KEY), local.getItem(REV_KEY));
    /* riapertura: stessi dati */
    const again = new Store({ storage: await openStorage({ local, backend: idb }), now: () => NOW });
    assert.equal(again.data.settings.maskAmounts, true);
  });

  test("copia non verificata: resta su localStorage e i dati ci sono tutti", async () => {
    const raw = JSON.stringify(richData());
    const local = memoryStorage({ [STORAGE_KEY]: raw });
    const storage = await openStorage({ local, backend: fakeIdb({}, { corrupt: true }) });
    assert.equal(storage.idb, null);
    assert.equal(new Store({ storage, now: () => NOW }).data.transactions.length, 9);
    assert.equal(local.getItem(PREMIGRATION_PREFIX + "3"), raw, "il documento originale resta conservato");
  });

  test("IndexedDB assente: funziona come prima su localStorage", async () => {
    const local = memoryStorage({ [STORAGE_KEY]: JSON.stringify(richData()) });
    const storage = await openStorage({ local, factory: undefined });
    const s = new Store({ storage, now: () => NOW });
    s.setSetting("quickMode", true);
    assert.equal(JSON.parse(local.getItem(STORAGE_KEY)).settings.quickMode, true);
    assert.ok(Number(local.getItem(REV_KEY)) >= 1, "il contatore segue le scritture");
  });

  test("IndexedDB che non risponde: dopo il tempo massimo si usa localStorage", async () => {
    const local = memoryStorage({ [STORAGE_KEY]: JSON.stringify(richData()) });
    const hang = { readAll: () => new Promise(() => {}), write: async () => {} };
    const storage = await openStorage({ local, backend: hang, timeoutMs: 20 });
    assert.equal(storage.idb, null);
    assert.equal(new Store({ storage, now: () => NOW }).data.transactions.length, 9);
  });

  test("senza IndexedDB lo spazio pieno viene segnalato", async () => {
    const local = memoryStorage();
    local.setItem = () => { throw new Error("QuotaExceededError"); };
    let reported = 0;
    const s = new Store({ storage: await openStorage({ local, factory: undefined }), now: () => NOW, onSaveError: () => reported++ });
    assert.equal(s.save(), false);
    assert.equal(reported, 1);
  });

  test("con IndexedDB la copia di riserva piena non blocca il salvataggio", async () => {
    const local = memoryStorage({ [STORAGE_KEY]: JSON.stringify(richData()) });
    const idb = fakeIdb();
    const storage = await openStorage({ local, backend: idb });
    local.setItem = () => { throw new Error("QuotaExceededError"); };
    const s = new Store({ storage, now: () => NOW });
    s.setSetting("quickMode", true);
    assert.equal(s.save(), true);
    await s.flush();
    assert.equal(JSON.parse(idb.m.get(STORAGE_KEY)).settings.quickMode, true);
    /* al prossimo avvio vince IndexedDB, più recente della riserva */
    const again = new Store({ storage: await openStorage({ local, backend: idb }), now: () => NOW });
    assert.equal(again.data.settings.quickMode, true);
  });

  test("scrittura su IndexedDB fallita: viene segnalata e al riavvio vince localStorage", async () => {
    const local = memoryStorage({ [STORAGE_KEY]: JSON.stringify(richData()) });
    const idb = fakeIdb();
    const storage = await openStorage({ local, backend: idb });
    let errors = 0;
    storage.onWriteError = () => errors++;
    storage.idb = fakeIdb({}, { failWrite: true });
    const s = new Store({ storage, now: () => NOW });
    s.setSetting("quickMode", true);
    await s.flush();
    assert.equal(errors, 1);
    const again = new Store({ storage: await openStorage({ local, backend: idb }), now: () => NOW });
    assert.equal(again.data.settings.quickMode, true);
  });

  test("azzeramento: toglie i dati da entrambe le copie", async () => {
    const local = memoryStorage({ [STORAGE_KEY]: JSON.stringify(richData()) });
    const idb = fakeIdb();
    const s = new Store({ storage: await openStorage({ local, backend: idb }), now: () => NOW });
    s.clearAll();
    await s.flush();
    assert.equal(idb.m.has(STORAGE_KEY), false);
    assert.equal(idb.m.has(PREMIGRATION_PREFIX + "idb"), false);
    assert.equal(local.getItem(STORAGE_KEY), null);
    const again = new Store({ storage: await openStorage({ local, backend: idb }), now: () => NOW });
    assert.equal(again.data.transactions.length, 0);
  });
});
