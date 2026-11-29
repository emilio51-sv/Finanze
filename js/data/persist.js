/**
 * Archivio dei dati sul dispositivo: IndexedDB come copia principale, localStorage come copia di riserva.
 *
 * Lo Store lavora in modo sincrono su un'interfaccia uguale a localStorage (getItem, setItem, …).
 * Questo modulo gliela offre: all'avvio legge tutto da IndexedDB in memoria, poi ogni scrittura
 * aggiorna subito la memoria e, in sequenza, IndexedDB e localStorage.
 *
 * localStorage resta aggiornato per tre motivi: il tema si legge prima del primo disegno
 * (index.html), una versione precedente dell'app ritroverebbe i dati intatti, e se IndexedDB
 * non si apre l'app continua a funzionare come prima.
 *
 * Ogni scrittura alza un contatore (REV_KEY) salvato in entrambi gli archivi: all'avvio vince
 * la copia più recente, così nessuna modifica va persa anche se un avvio è avvenuto senza IndexedDB.
 */
import { STORAGE_KEY, LEGACY_KEYS, PREMIGRATION_PREFIX } from "./schema.js";

export const REV_KEY = "finanze_pwa_rev";
export const DB_NAME = "apex";
const OBJECT_STORE = "kv";
const OPEN_TIMEOUT_MS = 4000;

/** Le chiavi che appartengono all'app (tutto il resto di localStorage viene ignorato). */
export function isAppKey(k) {
  return k === STORAGE_KEY || k === REV_KEY || LEGACY_KEYS.includes(k) || k.startsWith(PREMIGRATION_PREFIX);
}

function revOf(map) {
  const n = Number(map.get(REV_KEY));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Quale copia usare all'avvio. Funzione pura, provata nei test.
 * @param {Map<string,string>} local  chiavi dell'app lette da localStorage
 * @param {Map<string,string>} idb    chiavi lette da IndexedDB
 * @returns {"idb" | "local"}
 */
export function chooseSource(local, idb) {
  const localDoc = local.get(STORAGE_KEY) ?? null;
  const idbDoc = idb.get(STORAGE_KEY) ?? null;
  const localHasData = localDoc !== null || LEGACY_KEYS.some((k) => local.has(k));
  if (idbDoc === null) return localHasData ? "local" : "idb";
  if (localDoc === null || localDoc === idbDoc) return "idb";
  const lr = revOf(local), ir = revOf(idb);
  /* salvato da un avvio senza IndexedDB */
  if (lr > ir) return "local";
  /* stesso contatore ma contenuto diverso: l'ha scritto una versione dell'app che non conosce IndexedDB */
  if (lr === ir) return "local";
  /* la copia di riserva è rimasta indietro (per esempio spazio pieno): vale IndexedDB */
  return "idb";
}

/** Archivio sincrono in memoria che replica ogni scrittura su IndexedDB (se c'è) e su localStorage. */
export class MirroredStorage {
  /**
   * @param {{ initial: Map<string,string>, local?: Storage|null, idb?: { write: (ops: [string, string|null][]) => Promise<void> } | null, onWriteError?: (e: Error) => void }} opts
   */
  constructor({ initial, local = null, idb = null, onWriteError = () => {} }) {
    this.m = new Map(initial);
    this.local = local;
    this.idb = idb;
    this.onWriteError = onWriteError;
    this.pending = new Map();
    this.chain = Promise.resolve();
    this.scheduled = false;
  }

  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }

  setItem(k, v) {
    const value = String(v);
    this.m.set(k, value);
    if (k === STORAGE_KEY) this.bumpRev();
    this.mirrorLocal(k, value);
    this.queue(k, value);
  }

  removeItem(k) {
    this.m.delete(k);
    this.mirrorLocal(k, null);
    this.queue(k, null);
  }

  bumpRev() {
    const rev = String(revOf(this.m) + 1);
    this.m.set(REV_KEY, rev);
    this.queue(REV_KEY, rev);
    this._revPending = rev;
  }

  /** Copia di riserva: se non c'è spazio la si lascia com'è, la copia principale resta IndexedDB. */
  mirrorLocal(k, value) {
    if (!this.local) return;
    try {
      if (value === null) this.local.removeItem(k);
      else this.local.setItem(k, value);
      /* il contatore segue il documento solo se il documento è stato scritto davvero */
      if (k === STORAGE_KEY && value !== null && this._revPending) this.local.setItem(REV_KEY, this._revPending);
    } catch (e) {
      /* senza IndexedDB localStorage è l'unica copia: lo spazio pieno va segnalato */
      if (!this.idb) throw e;
    }
    this._revPending = null;
  }

  queue(k, value) {
    if (!this.idb) return;
    this.pending.set(k, value);
    if (this.scheduled) return;
    this.scheduled = true;
    /* le scritture ravvicinate partono insieme in una sola transazione */
    this.chain = this.chain.then(() => new Promise((r) => setTimeout(r, 0))).then(() => {
      this.scheduled = false;
      const ops = [...this.pending];
      this.pending.clear();
      return this.idb.write(ops);
    }).catch((e) => this.onWriteError(e));
  }

  /** Si risolve quando tutte le scritture fatte finora sono su IndexedDB. Da attendere prima di ricaricare la pagina. */
  flush() { return this.chain; }
}

/* ---------- IndexedDB ---------- */

function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function openDb(factory) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("IndexedDB: apertura troppo lenta")), OPEN_TIMEOUT_MS);
    const r = factory.open(DB_NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(OBJECT_STORE); };
    r.onsuccess = () => { clearTimeout(timer); resolve(r.result); };
    r.onerror = () => { clearTimeout(timer); reject(r.error); };
    r.onblocked = () => { clearTimeout(timer); reject(new Error("IndexedDB bloccato")); };
  });
}

/** Adattatore minimo: lettura di tutte le chiavi e scrittura in blocco in una transazione. */
export function idbBackend(db) {
  return {
    async readAll() {
      const t = db.transaction(OBJECT_STORE, "readonly").objectStore(OBJECT_STORE);
      const [keys, values] = await Promise.all([req(t.getAllKeys()), req(t.getAll())]);
      return new Map(keys.map((k, i) => [String(k), String(values[i])]));
    },
    write(ops) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(OBJECT_STORE, "readwrite");
        const os = tx.objectStore(OBJECT_STORE);
        for (const [k, v] of ops) { if (v === null) os.delete(k); else os.put(v, k); }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error("IndexedDB: scrittura annullata"));
      });
    }
  };
}

function safeLocalStorage() {
  try { return globalThis.localStorage || null; } catch (e) { return null; }
}

function readLocal(local) {
  const m = new Map();
  if (!local) return m;
  try {
    for (let i = 0; i < local.length; i++) {
      const k = local.key(i);
      if (k && isAppKey(k)) m.set(k, local.getItem(k));
    }
  } catch (e) { /* localStorage non leggibile */ }
  return m;
}

/**
 * Apre l'archivio. Se una copia in localStorage è più recente (primo avvio dopo l'aggiornamento,
 * o un avvio senza IndexedDB) la copia in IndexedDB e la rilegge per verificarla prima di usarla.
 * Qualunque problema con IndexedDB fa ripiegare su localStorage, come nelle versioni precedenti.
 * @returns {Promise<MirroredStorage>}
 */
export async function openStorage({ local = safeLocalStorage(), factory = globalThis.indexedDB, backend = null, onWriteError = () => {}, timeoutMs = 8000 } = {}) {
  const localMap = readLocal(local);
  try {
    return await withTimeout(openIdb({ local, localMap, factory, backend, onWriteError }), timeoutMs);
  } catch (e) {
    console.warn("Archivio: uso localStorage", e);
    return new MirroredStorage({ initial: localMap, local, idb: null, onWriteError });
  }
}

function withTimeout(promise, ms) {
  let timer;
  const t = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("IndexedDB: tempo scaduto")), ms); });
  return Promise.race([promise, t]).finally(() => clearTimeout(timer));
}

async function openIdb({ local, localMap, factory, backend, onWriteError }) {
  if (!backend && !factory) throw new Error("IndexedDB non disponibile");
  const idb = backend || idbBackend(await openDb(factory));
  let idbMap = await idb.readAll();
  if (chooseSource(localMap, idbMap) === "local") {
    const ops = [...localMap];
    /* al primo passaggio a IndexedDB resta anche una copia fissa dei dati com'erano */
    if (!idbMap.has(STORAGE_KEY) && localMap.has(STORAGE_KEY)) ops.push([PREMIGRATION_PREFIX + "idb", localMap.get(STORAGE_KEY)]);
    await idb.write(ops);
    idbMap = await idb.readAll();
    for (const [k, v] of localMap) {
      if (idbMap.get(k) !== v) throw new Error(`IndexedDB: verifica della copia fallita (${k})`);
    }
  }
  return new MirroredStorage({ initial: idbMap, local, idb, onWriteError });
}
