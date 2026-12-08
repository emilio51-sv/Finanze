/**
 * Client minimo dell'API Claude per il browser, con la chiave di chi usa l'app.
 *
 * L'app non ha dipendenze né bundler, quindi niente SDK: una fetch verso api.anthropic.com con
 * gli stessi campi dell'SDK. La chiave va solo ad Anthropic; l'intestazione
 * anthropic-dangerous-direct-browser-access serve proprio alle chiamate dal browser con la propria chiave.
 * Espone la stessa forma usata da core/assistant-ai.js: messages.create e beta.messages.create.
 */
export const API_URL = "https://api.anthropic.com";
export const API_VERSION = "2026-10-21";

/** Una chiave API di Anthropic ha questa forma; il resto lo dice l'API. */
export const looksLikeKey = (key) => typeof key === "string" && /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim());

export class AiError extends Error {
  constructor(status, type, message) {
    super(message || type || `errore ${status}`);
    this.status = status;
    this.type = type || "";
  }
  /** Credito finito sull'account della chiave. */
  get noCredit() { return this.status === 400 && /credit balance/i.test(this.message); }
}

function headers(apiKey, betas) {
  const h = {
    "content-type": "application/json",
    "x-api-key": apiKey.trim(),
    "anthropic-version": API_VERSION,
    "anthropic-dangerous-direct-browser-access": "true"
  };
  if (betas && betas.length) h["anthropic-beta"] = betas.join(",");
  return h;
}

async function call(fetchImpl, apiKey, path, { method = "POST", body, betas } = {}) {
  let res;
  try {
    res = await fetchImpl(API_URL + path, { method, headers: headers(apiKey, betas), body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw new AiError(0, "network", "rete non raggiungibile");
  }
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok) throw new AiError(res.status, data?.error?.type, data?.error?.message);
  return data;
}

export function createAiClient(apiKey, fetchImpl = globalThis.fetch.bind(globalThis)) {
  return {
    messages: { create: (p) => call(fetchImpl, apiKey, "/v1/messages", { body: p }) },
    beta: {
      messages: {
        create: ({ betas, ...p }) => call(fetchImpl, apiKey, "/v1/messages", { body: p, betas })
      }
    },
    /** Controlla la chiave senza spendere: l'elenco dei modelli è gratuito. */
    check: () => call(fetchImpl, apiKey, "/v1/models?limit=1", { method: "GET" })
  };
}
