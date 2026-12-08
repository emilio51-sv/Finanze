/**
 * Finanze · server del promemoria serale (Cloudflare Worker, piano gratuito).
 *
 * Conserva solo l'iscrizione push del telefono, l'ora scelta e il giorno dell'ultima
 * registrazione. Nessun importo, nessun movimento, nessun dato personale.
 *
 *   POST /subscribe     { subscription, hour, timeZone, always }  iscrive o aggiorna ("always": anche nei giorni registrati)
 *   POST /unsubscribe   { endpoint }                      cancella
 *   POST /logged        { endpoint, date }                "oggi ho registrato": niente promemoria stasera
 *   POST /ai            { code, messages, context, about }  assistente personale (vedi assistant.js)
 *   cron ogni 15 minuti                                   manda il promemoria a chi è all'ora giusta
 *
 * Variabili (wrangler.toml / secret): ALLOWED_ORIGIN, VAPID_PUBLIC_KEY, VAPID_PRIVATE_JWK, VAPID_SUBJECT
 * Assistente (solo secret, facoltativi): ANTHROPIC_API_KEY, APEX_CODICE_AI
 * Archivio: KV namespace legato come SUBS.
 */
import Anthropic from "@anthropic-ai/sdk";
import { cleanSubscription, isPushEndpoint, shouldNotify, localNow } from "./logic.js";
import { answer, cleanAiRequest, sameCode, MAX_AI_BODY, DAILY_LIMIT, MAX_BAD_CODES } from "./assistant.js";

const MAX_BODY = 4096;

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const keyFor = async (endpoint) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));

function cors(env, res) {
  res.headers.set("Access-Control-Allow-Origin", env.ALLOWED_ORIGIN);
  res.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.headers.set("Access-Control-Allow-Headers", "Content-Type");
  res.headers.set("Vary", "Origin");
  return res;
}
const json = (env, status, data) => cors(env, new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }));

async function readBody(req, max = MAX_BODY) {
  const text = await req.text();
  if (text.length > max) return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}

/** JWT VAPID firmato ES256 con la chiave privata (JWK) del server. */
async function vapidAuth(env, endpoint) {
  const aud = new URL(endpoint).origin;
  const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT })}`;
  const key = await crypto.subtle.importKey("jwk", JSON.parse(env.VAPID_PRIVATE_JWK), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64url(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}

/** Push senza contenuto: il service worker dell'app mostra il testo del promemoria. */
async function sendPush(env, sub) {
  return fetch(sub.endpoint, {
    method: "POST",
    headers: { Authorization: await vapidAuth(env, sub.endpoint), TTL: "3600", Urgency: "normal", "Content-Length": "0" }
  });
}

/** Contatore del giorno (UTC) in KV: richieste all'assistente o codici sbagliati. */
async function bump(env, name) {
  const key = `${name}:${new Date().toISOString().slice(0, 10)}`;
  const n = Number(await env.SUBS.get(key)) + 1;
  await env.SUBS.put(key, String(n), { expirationTtl: 2 * 86400 });
  return n;
}
const countOf = async (env, name) => Number(await env.SUBS.get(`${name}:${new Date().toISOString().slice(0, 10)}`)) || 0;

/** Assistente personale: risponde solo a chi manda il codice giusto. */
async function assistant(env, body) {
  if (!env.ANTHROPIC_API_KEY || !env.APEX_CODICE_AI) return json(env, 503, { error: "assistente non configurato" });
  const req = cleanAiRequest(body);
  if (!req) return json(env, 400, { error: "richiesta non valida" });
  if (await countOf(env, "ai-bad") >= MAX_BAD_CODES) return json(env, 429, { error: "troppi tentativi, riprova domani" });
  if (!(await sameCode(req.code, env.APEX_CODICE_AI))) { await bump(env, "ai-bad"); return json(env, 401, { error: "codice non valido" }); }
  if (req.check) return json(env, 200, { ok: true });
  if (await bump(env, "ai") > DAILY_LIMIT) return json(env, 429, { error: "limite di oggi raggiunto" });
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1 });
  try {
    return json(env, 200, await answer(client, req));
  } catch (e) {
    const status = e instanceof Anthropic.RateLimitError ? 429 : e instanceof Anthropic.AuthenticationError ? 503 : 502;
    console.error("assistente", e?.status, e?.message);
    return json(env, status, { error: status === 503 ? "chiave dell'assistente non valida" : "assistente non raggiungibile" });
  }
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return cors(env, new Response(null, { status: 204 }));
    if (req.method !== "POST") return json(env, 405, { error: "metodo non ammesso" });
    if (req.headers.get("Origin") !== env.ALLOWED_ORIGIN) return json(env, 403, { error: "origine non ammessa" });
    const path = new URL(req.url).pathname;
    const body = await readBody(req, path === "/ai" ? MAX_AI_BODY : MAX_BODY);
    if (!body) return json(env, 400, { error: "richiesta non valida" });
    if (path === "/ai") return assistant(env, body);

    if (path === "/subscribe") {
      const sub = cleanSubscription(body);
      if (!sub) return json(env, 400, { error: "iscrizione non valida" });
      const id = await keyFor(sub.endpoint);
      const prev = await env.SUBS.get(id, "json");
      await env.SUBS.put(id, JSON.stringify({ ...sub, lastLogged: prev?.lastLogged || null, lastSent: prev?.lastSent || null }));
      return json(env, 200, { ok: true });
    }
    if (path === "/unsubscribe" || path === "/logged") {
      if (typeof body.endpoint !== "string" || !isPushEndpoint(body.endpoint)) return json(env, 400, { error: "endpoint non valido" });
      const id = await keyFor(body.endpoint);
      if (path === "/unsubscribe") { await env.SUBS.delete(id); return json(env, 200, { ok: true }); }
      const sub = await env.SUBS.get(id, "json");
      if (!sub) return json(env, 404, { error: "non iscritto" });
      const today = localNow(new Date(), sub.timeZone).date;
      if (sub.lastLogged !== today) await env.SUBS.put(id, JSON.stringify({ ...sub, lastLogged: today }));
      return json(env, 200, { ok: true });
    }
    return json(env, 404, { error: "percorso sconosciuto" });
  },

  async scheduled(event, env) {
    const now = new Date();
    let cursor;
    do {
      const page = await env.SUBS.list({ cursor });
      for (const { name } of page.keys) {
        const sub = await env.SUBS.get(name, "json");
        if (!sub || !shouldNotify(sub, now)) continue;
        const res = await sendPush(env, sub);
        /* iscrizione scaduta o revocata dal telefono: la tolgo */
        if (res.status === 404 || res.status === 410) { await env.SUBS.delete(name); continue; }
        if (res.ok) await env.SUBS.put(name, JSON.stringify({ ...sub, lastSent: localNow(now, sub.timeZone).date }));
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
  }
};
