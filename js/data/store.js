/**
 * Unico punto che legge e scrive i dati. Lavora su un'interfaccia uguale a localStorage:
 * nell'app è l'archivio di persist.js (IndexedDB con copia in localStorage), nei test una mappa
 * in memoria. Lo storage e l'orologio sono iniettabili, così il livello dati si prova senza browser.
 */
import { STORAGE_KEY, LEGACY_KEYS, PREMIGRATION_PREFIX } from "./schema.js";
import { migrate } from "./migrate.js";
import { checkBackupShape, MAX_BACKUP_BYTES } from "./validate.js";
import { closeElapsedCycles, duePendingSaving } from "../core/budget.js";
import { getPayrollPayments } from "../core/cycle.js";
import { pendingPostings } from "../core/recurring.js";
import { toLocalDateString } from "../core/dates.js";
import { creditGoals } from "../core/goals.js";
import { creditTaxes, withCurrentQuota, paymentSplit, closedContributions } from "../core/taxes.js";

export class Store {
  /**
   * @param {{ storage?: Storage, now?: () => Date, onSaveError?: (e: Error) => void }} [opts]
   */
  constructor({ storage = globalThis.localStorage, now = () => new Date(), onSaveError = () => {} } = {}) {
    this.storage = storage;
    this.now = now;
    this.onSaveError = onSaveError;
    this.data = this.load();
  }

  load() {
    let raw = null;
    try {
      raw = this.storage.getItem(STORAGE_KEY);
      for (const k of LEGACY_KEYS) raw = raw || this.storage.getItem(k);
    } catch (e) { raw = null; }
    let parsed = null;
    try { parsed = raw ? JSON.parse(raw) : null; } catch (e) { parsed = null; }
    if (raw && parsed === null) this.keepCopy("corrupt", raw);
    const { data, fromVersion, migrated, rejected } = migrate(parsed, this.now());
    if (raw && (migrated || rejected)) {
      this.keepCopy(fromVersion, raw);
      this.data = data;
      this.save();
    }
    return data;
  }

  /** Conserva una sola volta il documento grezzo prima di trasformarlo. */
  keepCopy(tag, raw) {
    try {
      const key = PREMIGRATION_PREFIX + tag;
      if (!this.storage.getItem(key)) this.storage.setItem(key, raw);
    } catch (e) { /* spazio pieno: la migrazione procede comunque */ }
  }

  /** @returns {boolean} vero se il salvataggio è riuscito */
  save() {
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      return true;
    } catch (e) {
      this.onSaveError(e);
      return false;
    }
  }

  /** Si risolve quando ogni scrittura è arrivata sul dispositivo: da attendere prima di ricaricare la pagina. */
  flush() {
    return this.storage && typeof this.storage.flush === "function" ? this.storage.flush() : Promise.resolve();
  }

  /* ---------- movimenti ---------- */
  addTx(tx) { this.data.transactions.unshift(tx); this.save(); }
  updateTx(tx) {
    const idx = this.data.transactions.findIndex((t) => t.id === tx.id);
    if (idx !== -1) { this.data.transactions[idx] = tx; this.save(); }
  }
  removeTx(id) {
    const idx = this.data.transactions.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    const removed = this.data.transactions.splice(idx, 1)[0];
    this.save();
    return { removed, idx };
  }
  /** Annulla una removeTx rimettendo il movimento nella posizione originale. */
  restoreTx({ removed, idx }) {
    this.data.transactions.splice(Math.min(idx, this.data.transactions.length), 0, removed);
    this.save();
  }
  findTx(id) { return this.data.transactions.find((t) => t.id === id) || null; }

  /* ---------- spese fisse e PAC ---------- */
  upsert(listName, item) {
    const list = this.data[listName];
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx !== -1) list[idx] = item; else list.push(item);
    this.save();
  }
  remove(listName, id) {
    this.data[listName] = this.data[listName].filter((x) => x.id !== id);
    this.save();
  }

  /**
   * Registra gli addebiti automatici delle spese fisse dovuti fino a oggi.
   * @returns {object[]} i movimenti creati
   */
  postDueRecurring() {
    const now = this.now();
    const posted = pendingPostings(this.data, now);
    const today = toLocalDateString(now);
    let changed = posted.length > 0;
    this.data.recurring.forEach((r) => {
      if (r.autoPost && r.postedThrough !== today && (!r.postedThrough || r.postedThrough < today)) { r.postedThrough = today; changed = true; }
    });
    if (posted.length) this.data.transactions.unshift(...posted);
    if (changed) this.save();
    return posted;
  }

  /** Limite di spesa per ciclo di una categoria; null lo toglie. */
  setCategoryLimit(id, limitCents) {
    const c = this.data.categories.find((x) => x.id === id);
    if (!c) return;
    c.limitCents = limitCents > 0 ? limitCents : null;
    this.save();
  }

  /* ---------- categorie personalizzate ---------- */
  /** Aggiunge o aggiorna una categoria (nome, icona, tono, nascosta). */
  saveCategory(cat) {
    const i = this.data.categories.findIndex((c) => c.id === cat.id);
    if (i >= 0) this.data.categories[i] = { ...this.data.categories[i], ...cat };
    else this.data.categories.push({ limitCents: null, ...cat });
    this.save();
  }

  /**
   * Elimina una categoria spostando movimenti e spese fisse in `moveTo`. Resta sempre almeno una categoria.
   * @returns {{ moved: number }|null}
   */
  removeCategory(id, moveTo) {
    const cats = this.data.categories;
    if (cats.length < 2 || id === moveTo || !cats.some((c) => c.id === moveTo)) return null;
    let moved = 0;
    for (const t of this.data.transactions) if (t.categoryId === id) { t.categoryId = moveTo; moved++; }
    for (const r of this.data.recurring) if (r.categoryId === id) r.categoryId = moveTo;
    this.data.categories = cats.filter((c) => c.id !== id);
    this.save();
    return { moved };
  }

  /* ---------- patrimonio ---------- */
  /**
   * Sposta soldi tra Cassa, fondo e obiettivi. Il saldo degli obiettivi cambia qui; Cassa e fondo li segue il registro.
   * Va controllato prima con `checkMove`. @returns {object} il movimento salvato
   */
  moveSavings({ from, to, amountCents, note = "" }) {
    const now = this.now();
    const move = { id: `mv_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, kind: "sposta", date: toLocalDateString(now), at: now.getTime(), from, to, amountCents, note };
    this.shiftGoal(from, -amountCents);
    this.shiftGoal(to, amountCents);
    this.data.savingsMoves.push(move);
    this.save();
    return move;
  }

  /** Annulla uno spostamento. */
  undoMove(id) {
    const i = this.data.savingsMoves.findIndex((m) => m.id === id && m.kind === "sposta");
    if (i < 0) return false;
    const m = this.data.savingsMoves.splice(i, 1)[0];
    this.shiftGoal(m.from, m.amountCents);
    this.shiftGoal(m.to, -m.amountCents);
    this.save();
    return true;
  }

  shiftGoal(ref, cents) {
    if (!ref.startsWith("goal:")) return;
    const g = this.data.goals.find((x) => x.id === ref.slice(5));
    if (g) g.currentCents = Math.max(0, (g.currentCents || 0) + cents);
  }

  /* ---------- tasse da pagare ---------- */
  findTax(id) { return this.data.taxes.find((t) => t.id === id) || null; }

  /** Aggiunge o modifica una tassa e ricalcola la quota del ciclo in corso. */
  saveTax(tax) {
    const prev = this.findTax(tax.id) || { note: "", estimated: false, setAside: false, contributions: [], paid: null };
    const next = withCurrentQuota({ ...prev, ...tax }, this.data.settings, this.now());
    this.upsert("taxes", next);
    return next;
  }

  /** Soldi delle tasse che tornano nella Cassa. @returns {string} id del movimento */
  taxToCassa(tax, amountCents, note) {
    const now = this.now();
    const id = `mv_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    this.data.savingsMoves.push({ id, kind: "sposta", date: toLocalDateString(now), at: now.getTime(), from: `tax:${tax.id}`, to: "cassa", amountCents, note });
    return id;
  }

  /**
   * Segna una tassa come pagata. Prima si usano i soldi messi da parte; il resto diventa una spesa del
   * ciclo (`source: "ciclo"`) o esce dalla Cassa (`"cassa"`). Se erano da parte più soldi, l'avanzo va in Cassa.
   */
  payTax(id, { amountCents, date, source }) {
    const tax = this.findTax(id);
    if (!tax || tax.paid) return null;
    const { restCents, surplusCents } = paymentSplit(tax, amountCents);
    const stamp = this.now().getTime();
    const paid = { date, amountCents, source: source === "cassa" ? "cassa" : "ciclo", txId: null, moveIds: [] };
    if (restCents && paid.source === "ciclo") {
      paid.txId = `tx_tax_${stamp}`;
      this.data.transactions.unshift({ id: paid.txId, type: "expense", amountCents: restCents, categoryId: this.taxCategory(), date, note: tax.name, createdAt: stamp });
    } else if (restCents) {
      const moveId = `sv_tax_${stamp}`;
      this.data.savingsMoves.push({ id: moveId, kind: "spesa", date, at: stamp, amountCents: restCents, note: tax.name });
      paid.moveIds.push(moveId);
    }
    if (surplusCents) paid.moveIds.push(this.taxToCassa(tax, surplusCents, tax.name));
    tax.paid = paid;
    this.save();
    return tax;
  }

  /** Categoria della spesa di una tassa: Varie, o la prima se Varie non c'è più. */
  taxCategory() {
    const cats = this.data.categories;
    return (cats.find((c) => c.id === "varie") || cats[0] || { id: "varie" }).id;
  }

  /** Annulla il pagamento: toglie il movimento e gli spostamenti creati, la tassa torna da pagare. */
  undoTaxPayment(id) {
    const tax = this.findTax(id);
    if (!tax || !tax.paid) return false;
    const { txId, moveIds } = tax.paid;
    this.data.transactions = this.data.transactions.filter((t) => t.id !== txId);
    this.data.savingsMoves = this.data.savingsMoves.filter((m) => !moveIds.includes(m.id));
    tax.paid = null;
    this.save();
    this.creditTaxes();
    return true;
  }

  /**
   * Elimina una tassa da pagare. La quota di questo ciclo torna spendibile, i soldi messi da parte nei cicli
   * chiusi passano nella Cassa; in quel caso la voce resta nascosta nei dati, perché quei cicli la contano.
   * @returns {object|null} la tassa com'era, da passare a `restoreTax` per annullare
   */
  removeTax(id) {
    const tax = this.findTax(id);
    if (!tax || tax.paid) return null;
    const before = JSON.parse(JSON.stringify(tax));
    const closed = closedContributions(tax, this.data.settings, this.now());
    if (!closed.length) {
      this.remove("taxes", id);
      return before;
    }
    tax.contributions = closed;
    tax.removed = true;
    tax.moveId = this.taxToCassa(tax, closed.reduce((a, c) => a + c.cents, 0), tax.name);
    this.save();
    return before;
  }

  /** Annulla `removeTax`. */
  restoreTax(before) {
    const cur = this.findTax(before.id);
    if (cur && cur.moveId) this.data.savingsMoves = this.data.savingsMoves.filter((m) => m.id !== cur.moveId);
    this.upsert("taxes", before);
  }

  /**
   * Un movimento della Cassa nato da una tassa si annulla insieme al pagamento o all'eliminazione che l'ha creato.
   * @returns {boolean} vero se il movimento era di una tassa
   */
  undoTaxMove(moveId) {
    const paid = this.data.taxes.find((t) => t.paid && t.paid.moveIds.includes(moveId));
    if (paid) return this.undoTaxPayment(paid.id);
    const removed = this.data.taxes.find((t) => t.removed && t.moveId === moveId);
    if (!removed) return false;
    const { removed: _r, moveId: _m, ...tax } = removed;
    this.restoreTax(tax);
    this.creditTaxes();
    return true;
  }

  /* ---------- parametri ---------- */
  setSetting(key, value) { this.data.settings[key] = value; this.save(); }

  /** Registra (o sostituisce, se la data esiste) un accredito di stipendio. */
  upsertPayrollPayment(payment) {
    const payments = getPayrollPayments(this.data.settings);
    const i = payments.findIndex((p) => p.date === payment.date);
    if (i >= 0) payments[i] = payment; else payments.push(payment);
    this.data.settings.payrollPayments = payments.sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Sostituisce le fotografie dei cicli chiusi (dopo un ricalcolo per modifiche a posteriori). */
  setSnapshots(snapshots) { this.data.cycleSnapshots = snapshots; this.save(); }

  /** Congela i cicli conclusi fino a oggi. @returns {boolean} vero se ha aggiunto fotografie */
  closeElapsedCycles() {
    const { snapshots, changed } = closeElapsedCycles(this.data, this.now());
    if (changed) { this.data.cycleSnapshots = snapshots; this.save(); }
    this.applyPendingSaving();
    this.creditGoals();
    this.creditTaxes();
    return changed;
  }

  /** Versa nei piani di accumulo la quota dei cicli iniziati. @returns {boolean} */
  creditGoals() {
    const { goals, changed } = creditGoals(this.data.goals, this.data.settings, this.now());
    if (!changed) return false;
    this.data.goals = goals;
    this.save();
    return true;
  }

  /** Mette da parte la quota del ciclo in corso per le tasse che la prevedono. @returns {boolean} */
  creditTaxes() {
    const { taxes, changed } = creditTaxes(this.data.taxes, this.data.settings, this.now());
    if (!changed) return false;
    this.data.taxes = taxes;
    this.save();
    return true;
  }

  /** Il risparmio scelto "dal prossimo ciclo" entra in vigore se il ciclo è cambiato. @returns {boolean} */
  applyPendingSaving() {
    const next = duePendingSaving(this.data.settings, this.now());
    if (!next) return false;
    this.data.settings = next;
    this.save();
    return true;
  }

  /* ---------- backup ---------- */
  /** Il contenuto del backup; `markBackup` va chiamato solo quando il file è stato davvero salvato. */
  exportJson() {
    return JSON.stringify({ ...this.data, settings: { ...this.data.settings, lastBackupDate: this.now().toISOString() } }, null, 2);
  }

  markBackup() {
    this.data.settings.lastBackupDate = this.now().toISOString();
    this.data.settings.backupReminder = { ...this.data.settings.backupReminder, snoozeUntil: null };
    this.save();
  }

  /**
   * Prepara l'import di un backup senza toccare i dati attuali.
   * @returns {{ ok: true, data: object, count: number, rejected: number } | { ok: false, error: string }}
   */
  static prepareImport(text, now) {
    if (typeof text !== "string" || text.length > MAX_BACKUP_BYTES) return { ok: false, error: "File troppo grande per essere un backup di APEX" };
    let d;
    try { d = JSON.parse(text); } catch (e) { return { ok: false, error: "File non valido: non è un backup di APEX" }; }
    const shapeError = checkBackupShape(d);
    if (shapeError) return { ok: false, error: shapeError };
    const { data, rejected } = migrate(d, now);
    return { ok: true, data, count: data.transactions.length, rejected };
  }

  /** Sostituisce tutti i dati (dopo prepareImport e la conferma dell'utente). */
  replaceAll(data) {
    this.data = data;
    return this.save();
  }

  /** Elimina tutti i dati salvati, comprese le copie pre-migrazione. */
  clearAll() {
    const keys = [STORAGE_KEY, ...LEGACY_KEYS];
    try {
      for (let i = 0; i < this.storage.length; i++) {
        const k = this.storage.key(i);
        if (k && k.startsWith(PREMIGRATION_PREFIX)) keys.push(k);
      }
      keys.forEach((k) => this.storage.removeItem(k));
    } catch (e) { /* nulla da fare */ }
  }
}


