/**
 * Promemoria settimanale del backup: calcolo puro, nessun DOM.
 * `settings.lastBackupDate` è un istante ISO; i giorni si contano sul calendario locale.
 */
import { toLocalDateString, startOfDay, addDays } from "./dates.js";

export const BACKUP_EVERY_DAYS = 7;

/** Giorni di calendario trascorsi dall'ultimo backup, o null se non è mai stato fatto. */
export function daysSinceBackup(settings, now) {
  if (!settings.lastBackupDate) return null;
  const last = new Date(settings.lastBackupDate);
  if (Number.isNaN(last.getTime())) return null;
  return Math.max(0, Math.round((startOfDay(now) - startOfDay(last)) / 86400000));
}

/**
 * Se mostrare il promemoria: acceso, ci sono dati da salvare, ultimo backup mai fatto o di almeno
 * 7 giorni fa, e non rimandato a un giorno successivo a oggi.
 */
export function backupDue(settings, hasData, now) {
  const r = settings.backupReminder;
  if (!r || r.enabled === false || !hasData) return false;
  if (r.snoozeUntil && r.snoozeUntil > toLocalDateString(now)) return false;
  const days = daysSinceBackup(settings, now);
  return days === null || days >= BACKUP_EVERY_DAYS;
}

/** "Più tardi": il promemoria torna domani. */
export const snoozeUntil = (now) => toLocalDateString(addDays(now, 1));

/** Riga di stato: "Ultimo backup: oggi", "ieri", "5 giorni fa" o "mai". */
export function backupAgeText(settings, now) {
  const d = daysSinceBackup(settings, now);
  if (d === null) return "Ultimo backup: mai";
  if (d === 0) return "Ultimo backup: oggi";
  if (d === 1) return "Ultimo backup: ieri";
  return `Ultimo backup: ${d} giorni fa`;
}

export const backupFileName = (now) => `finanze-backup-${toLocalDateString(now)}.json`;
