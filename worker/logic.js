/**
 * Logica pura del promemoria serale, condivisa dal Worker e dai test.
 * Nessun accesso a rete o archivio: la data è sempre un argomento.
 */

/** Servizi push accettati: solo quelli dei browser, mai URL arbitrari. */
export const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export function isPushEndpoint(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch (e) { return false; }
}

/** Data (YYYY-MM-DD) e ora locali in un fuso orario IANA. */
export function localNow(date, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23"
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** Fuso orario valido, altrimenti Europe/Rome. */
export function safeTimeZone(tz) {
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return tz; } catch (e) { return "Europe/Rome"; }
}

/**
 * Iscrizione ripulita da ciò che arriva dall'app, o null se non valida.
 * Si conservano solo endpoint, chiavi, ora e fuso: nessun importo, nessun movimento.
 */
export function cleanSubscription(body) {
  const sub = body && body.subscription;
  if (!sub || typeof sub.endpoint !== "string" || !isPushEndpoint(sub.endpoint) || sub.endpoint.length > 1000) return null;
  const hour = Number.isInteger(body.hour) && body.hour >= 0 && body.hour <= 23 ? body.hour : 21;
  return { endpoint: sub.endpoint, keys: sub.keys && typeof sub.keys === "object" ? { p256dh: String(sub.keys.p256dh || ""), auth: String(sub.keys.auth || "") } : null, hour, always: body.always === true, timeZone: safeTimeZone(body.timeZone), lastLogged: null, lastSent: null };
}

/** Va mandato il promemoria adesso? Solo all'ora scelta, una volta al giorno; salta i giorni già registrati, a meno di "ogni sera". */
export function shouldNotify(sub, now) {
  const { date, hour } = localNow(now, sub.timeZone);
  return hour === sub.hour && sub.lastSent !== date && (sub.always === true || sub.lastLogged !== date);
}
