/**
 * Backup: salvataggio con il foglio di condivisione di iOS ("Salva in File" → iCloud Drive)
 * e promemoria settimanale in Oggi. Dove la condivisione di file non c'è, il backup si scarica.
 * Una PWA non può scrivere da sola in iCloud: serve sempre il tocco su "Salva in File".
 */
import { $ } from "./dom.js";
import { ctx } from "./context.js";
import { backupDue, backupAgeText, backupFileName, snoozeUntil } from "../core/backup.js";

function download(json, name) {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Salva il backup. Con `share` apre il foglio di condivisione se il browser sa condividere file.
 * Restituisce "shared", "downloaded" o "cancelled"; la data dell'ultimo backup si aggiorna solo
 * se il file è stato consegnato.
 */
export async function saveBackup({ share = true } = {}) {
  const now = new Date();
  const json = ctx.store.exportJson();
  const name = backupFileName(now);
  if (share && navigator.share && navigator.canShare && typeof File === "function") {
    const file = new File([json], name, { type: "application/json" });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Backup Finanze" });
        ctx.store.markBackup();
        return "shared";
      } catch (e) {
        if (e && e.name === "AbortError") return "cancelled";
        /* condivisione non riuscita: si ripiega sul download */
      }
    }
  }
  download(json, name);
  ctx.store.markBackup();
  return "downloaded";
}

const TOASTS = { shared: "Backup salvato", downloaded: "Backup scaricato" };

/** Salva, ridisegna e avvisa: usato dal promemoria e dal Menu. */
export async function saveBackupFlow() {
  const res = await saveBackup();
  ctx.actions.renderAll();
  if (TOASTS[res]) ctx.actions.showToast(TOASTS[res]);
}

export function renderBackupCard() {
  const { settings, transactions } = ctx.store.data;
  const now = new Date();
  const due = backupDue(settings, transactions.length > 0, now);
  $("#backup-card").classList.toggle("hidden", !due);
  if (due) $("#backup-card-age").textContent = backupAgeText(settings, now);
}

export function renderBackupSettings() {
  const { settings } = ctx.store.data;
  $("#backup-status-text").textContent = backupAgeText(settings, new Date());
  $("#cfg-backup-reminder").checked = settings.backupReminder.enabled;
}

export function initBackup() {
  $("#backup-card-save").addEventListener("click", saveBackupFlow);
  $("#backup-card-later").addEventListener("click", () => {
    ctx.store.setSetting("backupReminder", { ...ctx.store.data.settings.backupReminder, snoozeUntil: snoozeUntil(new Date()) });
    renderBackupCard();
    ctx.actions.showToast("Te lo ricordo domani");
  });
  $("#cfg-backup-reminder").addEventListener("change", (e) => {
    ctx.store.setSetting("backupReminder", { enabled: e.target.checked, snoozeUntil: null });
    ctx.actions.renderAll();
  });
}
