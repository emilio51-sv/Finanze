/**
 * Client minimo dell'API Claude per il browser, con la chiave di chi usa l'app.
 *
 * L'app non ha dipendenze né bundler, quindi niente SDK: una fetch verso api.anthropic.com con
 * gli stessi campi dell'SDK. La chiave va solo ad Anthropic; l'intestazione
 * anthropic-dangerous-direct-browser-access serve proprio alle chiamate dal browser con la propria chiave.
 * Espone la stessa forma usata da core/assistant-ai.js: messages.create e beta.messages.create,
 * più messages.stream che riceve il testo mentre viene scritto (eventi SSE dell'API).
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

/**
 * Ricompone un messaggio dagli eventi SSE dell'API, come lo darebbe messages.create.
 * feed riceve un evento alla volta (righe "event:" e "data:"); onText riceve i pezzi di testo appena arrivano.
 */
export function sseMessage() {
  let msg = null;
  const blocks = [];
  const json = [];
  return {
    feed(chunk, onText) {
      const data = chunk.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (!data) return;
      let ev;
      try { ev = JSON.parse(data); } catch (e) { return; }
      switch (ev.type) {
        case "message_start":
          msg = { ...ev.message, content: [] };
          break;
        case "content_block_start":
          blocks[ev.index] = { ...ev.content_block };
          if (ev.content_block?.type === "tool_use") json[ev.index] = "";
          break;
        case "content_block_delta": {
          const b = blocks[ev.index];
          const d = ev.delta || {};
          if (!b) break;
          if (d.type === "text_delta") { b.text = (b.text || "") + d.text; if (onText && d.text) onText(d.text); }
          else if (d.type === "input_json_delta") json[ev.index] += d.partial_json || "";
          break;
        }
        case "content_block_stop": {
          const b = blocks[ev.index];
          if (b && b.type === "tool_use") { try { b.input = json[ev.index] ? JSON.parse(json[ev.index]) : (b.input || {}); } catch (e) { b.input = {}; } }
          break;
        }
        case "message_delta":
          if (msg) { Object.assign(msg, ev.delta || {}); msg.usage = { ...(msg.usage || {}), ...(ev.usage || {}) }; }
          break;
        case "error":
          throw new AiError(ev.error?.type === "overloaded_error" ? 529 : 500, ev.error?.type, ev.error?.message);
        default:
          break;
      }
    },
    message() {
      if (!msg) throw new AiError(0, "network", "risposta incompleta");
      msg.content = blocks.filter(Boolean);
      return msg;
    }
  };
}

async function stream(fetchImpl, apiKey, body, onText) {
  let res;
  try {
    res = await fetchImpl(API_URL + "/v1/messages", { method: "POST", headers: headers(apiKey), body: JSON.stringify({ ...body, stream: true }) });
  } catch (e) {
    throw new AiError(0, "network", "rete non raggiungibile");
  }
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    throw new AiError(res.status, data?.error?.type, data?.error?.message);
  }
  const acc = sseMessage();
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf = (buf + dec.decode(value, { stream: true })).replace(/\r\n/g, "\n");
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) { acc.feed(buf.slice(0, i), onText); buf = buf.slice(i + 2); }
    }
  } catch (e) {
    if (e instanceof AiError) throw e;
    throw new AiError(0, "network", "connessione interrotta");
  }
  if (buf.trim()) acc.feed(buf, onText);
  return acc.message();
}

export function createAiClient(apiKey, fetchImpl = globalThis.fetch.bind(globalThis)) {
  return {
    messages: {
      create: (p) => call(fetchImpl, apiKey, "/v1/messages", { body: p }),
      stream: (p, onText) => stream(fetchImpl, apiKey, p, onText)
    },
    beta: {
      messages: {
        create: ({ betas, ...p }) => call(fetchImpl, apiKey, "/v1/messages", { body: p, betas })
      }
    },
    /** Controlla la chiave senza spendere: l'elenco dei modelli è gratuito. */
    check: () => call(fetchImpl, apiKey, "/v1/models?limit=1", { method: "GET" })
  };
}
