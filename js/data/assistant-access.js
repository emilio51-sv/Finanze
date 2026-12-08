/**
 * Codice personale dell'assistente, solo su questo telefono.
 * Sta in una chiave a parte di localStorage, fuori dal documento dei dati: non finisce nei backup
 * e non passa da un telefono all'altro con un ripristino.
 */
export const AI_KEY = "apex_assistente_v1";

export function readAiAccess(storage = globalThis.localStorage) {
  try {
    const v = JSON.parse(storage.getItem(AI_KEY) || "null");
    return v && typeof v.code === "string" && v.code ? { code: v.code, about: typeof v.about === "string" ? v.about : "" } : null;
  } catch (e) { return null; }
}

export function writeAiAccess(access, storage = globalThis.localStorage) {
  try {
    if (access) storage.setItem(AI_KEY, JSON.stringify({ code: access.code, about: access.about || "" }));
    else storage.removeItem(AI_KEY);
    return true;
  } catch (e) { return false; }
}
