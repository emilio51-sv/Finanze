import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { richData, NOW } from "./fixtures.js";
import { migrate } from "../js/data/migrate.js";
import { closeElapsedCycles } from "../js/core/budget.js";
import { buildAiContext, historyForServer, proposalToTx, describeReply, richText, MAX_HISTORY } from "../js/core/assistant.js";
import { readAiAccess, writeAiAccess, AI_KEY } from "../js/data/assistant-access.js";
import {
  cleanAiRequest, sameCode, cleanProposals, cleanAdvice, answer, fastTools, MODEL_FAST, MODEL_ADVICE, MAX_TURNS
} from "../worker/assistant.js";

const data = () => {
  const d = migrate(richData(), NOW).data;
  d.cycleSnapshots = closeElapsedCycles(d, NOW).snapshots;
  return d;
};

describe("contesto per l'assistente", () => {
  test("numeri del ciclo in euro, categorie e movimenti recenti per primi", () => {
    const c = buildAiContext(data(), NOW);
    assert.equal(c.oggi, "2026-11-28");
    assert.equal(c.ciclo.inizio, "2026-11-27");
    assert.equal(c.ciclo.stipendio, 1700);
    assert.equal(c.ciclo.speso_variabili, 45.5 + 12.9 + 8.99);
    assert.deepEqual(c.ciclo.per_categoria, { Benzina: 45.5, Svago: 12.9, Servizi: 8.99 });
    assert.ok(c.categorie.some((k) => k.id === "carburante" && k.nome === "Benzina"));
    assert.deepEqual(c.movimenti[0].slice(0, 2), ["2026-11-28", 8.99]);
    assert.ok(c.movimenti.some((m) => m[4] === "entrata" && m[1] === 250));
  });

  test("solo i due cicli chiusi prima del corrente, totali per categoria degli ultimi tre", () => {
    const c = buildAiContext(data(), NOW);
    assert.equal(c.cicli_chiusi.length, 3);
    assert.ok(!c.movimenti.some((m) => m[0] < "2026-09-26"), "niente movimenti di agosto");
    assert.ok(c.movimenti.some((m) => m[3] === "Grande spesa"));
    assert.deepEqual(c.cicli_chiusi[0].per_categoria, { Auto: 900, Acquisti: 450 });
  });

  test("niente foto, impostazioni o iscrizioni push", () => {
    const d = data();
    d.settings.profilePhoto = "data:image/png;base64,AAAA";
    const text = JSON.stringify(buildAiContext(d, NOW));
    assert.ok(!text.includes("base64"));
    assert.ok(!text.includes("endpoint"));
  });

  test("soldi sul conto e mesi coperti quando ci sono", () => {
    const d = data();
    d.settings.liquidity = { cents: 420000, date: "2026-11-01" };
    const c = buildAiContext(d, NOW);
    assert.equal(c.conto, 4200);
    assert.ok(c.mesi_coperti > 0);
    assert.equal(buildAiContext(data(), NOW).conto, null);
  });
});

describe("conversazione e risposte nell'app", () => {
  test("storia: solo testo, gli ultimi turni, si parte da una domanda", () => {
    const turns = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `t${i}` }));
    const h = historyForServer(turns);
    assert.ok(h.length <= MAX_HISTORY);
    assert.equal(h[0].role, "user");
    assert.deepEqual(Object.keys(h[0]), ["role", "text"]);
  });

  test("una proposta diventa un movimento valido, mai nel futuro", () => {
    const cats = data().categories;
    assert.deepEqual(proposalToTx({ type: "expense", amountCents: 130, categoryId: "svago", date: "2026-11-28", note: "Caffè" }, cats, "2026-11-28"),
      { type: "expense", amountCents: 130, categoryId: "svago", date: "2026-11-28", note: "Caffè" });
    assert.equal(proposalToTx({ type: "expense", amountCents: 500, categoryId: "boh", date: "2027-01-01" }, cats, "2026-11-28").date, "2026-11-28");
    assert.equal(proposalToTx({ type: "expense", amountCents: 500, categoryId: "boh" }, cats, "2026-11-28").categoryId, "varie");
    assert.equal(proposalToTx({ type: "income", amountCents: 3000, categoryId: "svago", date: "2026-11-27" }, cats, "2026-11-28").categoryId, undefined);
    assert.equal(proposalToTx({ type: "expense", amountCents: -5 }, cats, "2026-11-28"), null);
    assert.equal(proposalToTx({ type: "expense", amountCents: 1.5 }, cats, "2026-11-28").amountCents, 2);
  });

  test("testo con grassetto e paragrafi, senza HTML dal modello", () => {
    assert.equal(richText("Hai speso **86 €**.\n\nBene"), "<p>Hai speso <b>86 €</b>.</p><p>Bene</p>");
    assert.ok(!richText("<img src=x onerror=alert(1)>").includes("<img"));
  });

  test("riassunto della risposta per il turno successivo", () => {
    assert.match(describeReply({ kind: "spese", text: "Ecco:", spese: [{ note: "Caffè", amountCents: 130, date: "2026-11-28" }] }), /Caffè 1.3 €/);
    assert.match(describeReply({ kind: "consiglio", text: "Proposta.", voci: [{ nome: "Fondo", euro: 250 }] }), /Fondo: 250 €/);
  });

  test("codice solo su questo telefono, fuori dai dati e dai backup", () => {
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    assert.equal(readAiAccess(storage), null);
    writeAiAccess({ code: "segreto-lungo-123", about: "Fondo pensione" }, storage);
    assert.deepEqual(readAiAccess(storage), { code: "segreto-lungo-123", about: "Fondo pensione" });
    assert.ok(mem.has(AI_KEY) && !mem.has("finanze_pwa_master_v3"));
    writeAiAccess(null, storage);
    assert.equal(readAiAccess(storage), null);
  });
});

describe("server: richieste all'assistente", () => {
  const ctx = { oggi: "2026-11-28", categorie: [{ id: "svago", nome: "Svago" }, { id: "carburante", nome: "Benzina" }, { id: "varie", nome: "Varie" }] };

  test("codice confrontato per impronta: giusto, sbagliato, mancante", async () => {
    assert.equal(await sameCode("abc-def-ghi-123", "abc-def-ghi-123"), true);
    assert.equal(await sameCode("abc-def-ghi-124", "abc-def-ghi-123"), false);
    assert.equal(await sameCode("", "abc"), false);
    assert.equal(await sameCode("abc", undefined), false);
  });

  test("richiesta ripulita: verifica del codice e domanda", () => {
    assert.deepEqual(cleanAiRequest({ code: "x", check: true }), { code: "x", check: true });
    const r = cleanAiRequest({ code: "x", messages: [{ role: "assistant", text: "ciao" }, { role: "user", text: " caffè 1,30 " }], context: ctx });
    assert.deepEqual(r.messages, [{ role: "user", content: "caffè 1,30" }]);
    assert.equal(cleanAiRequest({ code: "x", messages: [{ role: "user", text: "a" }, { role: "assistant", text: "b" }], context: ctx }), null, "l'ultimo turno è una domanda");
    assert.equal(cleanAiRequest({ code: "x", messages: [{ role: "user", text: "a" }], context: {} }), null);
    assert.equal(cleanAiRequest({ messages: [{ role: "user", text: "a" }], context: ctx }), null);
    assert.equal(cleanAiRequest({ code: "x", messages: Array(MAX_TURNS + 1).fill({ role: "user", text: "a" }), context: ctx }), null);
  });

  test("movimenti proposti: centesimi interi, categorie note, date valide", () => {
    const out = cleanProposals([
      { tipo: "uscita", importo: 1.3, categoria: "svago", data: "2026-11-28", descrizione: "Caffè" },
      { tipo: "uscita", importo: 60, categoria: "inventata", data: "ieri", descrizione: "Pieno" },
      { tipo: "entrata", importo: 30, categoria: "svago", data: "2026-11-27", descrizione: "Rimborso" },
      { tipo: "uscita", importo: 0, categoria: "svago", data: "2026-11-28", descrizione: "x" }
    ], ctx);
    assert.deepEqual(out, [
      { type: "expense", amountCents: 130, date: "2026-11-28", note: "Caffè", categoryId: "svago" },
      { type: "expense", amountCents: 6000, date: "2026-11-28", note: "Pieno", categoryId: "varie" },
      { type: "income", amountCents: 3000, date: "2026-11-27", note: "Rimborso" }
    ]);
  });

  test("consiglio: voci positive e totale che torna", () => {
    const a = cleanAdvice({ testo: "Ok", totale: 999, voci: [{ nome: "Fondo", euro: 250, motivo: "m" }, { nome: "ETF", euro: 350.4, motivo: "m" }, { nome: "x", euro: -3, motivo: "" }] });
    assert.equal(a.totale, 600);
    assert.equal(a.voci.length, 2);
    assert.equal(cleanAdvice({ voci: [] }), null);
  });

  test("strumenti con schema rigido e categorie dell'app", () => {
    const [spese, consiglio] = fastTools(ctx);
    assert.equal(spese.strict, true);
    assert.deepEqual(spese.input_schema.properties.movimenti.items.properties.categoria.enum, ["svago", "carburante", "varie"]);
    assert.equal(consiglio.name, "consiglio_risparmi");
  });

  /** Client finto: registra le chiamate e restituisce le risposte preparate. */
  const fake = (fast, advice) => {
    const calls = [];
    return {
      calls,
      messages: { create: async (p) => { calls.push(p); return fast; } },
      beta: { messages: { create: async (p) => { calls.push(p); return advice; } } }
    };
  };
  const req = { code: "x", messages: [{ role: "user", content: "domanda" }], context: ctx, about: "Ho un fondo pensione" };

  test("spese: Haiku propone, l'app conferma", async () => {
    const c = fake({ stop_reason: "tool_use", content: [{ type: "tool_use", name: "proponi_movimenti", input: { testo: "Ecco", movimenti: [{ tipo: "uscita", importo: 1.3, categoria: "svago", data: "2026-11-28", descrizione: "Caffè" }] } }] });
    const r = await answer(c, req);
    assert.equal(r.kind, "spese");
    assert.equal(r.spese[0].amountCents, 130);
    assert.equal(c.calls.length, 1);
    assert.equal(c.calls[0].model, MODEL_FAST);
    assert.match(c.calls[0].system, /<dati>/);
    assert.match(c.calls[0].system, /Ho un fondo pensione/);
  });

  test("domande: risponde Haiku con testo", async () => {
    const c = fake({ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text: "Hai speso **86 €**." }] });
    assert.deepEqual(await answer(c, req), { kind: "testo", text: "Hai speso **86 €**." });
  });

  test("risparmi: Haiku passa a Sonnet, che risponde con le voci", async () => {
    const c = fake(
      { stop_reason: "tool_use", content: [{ type: "tool_use", name: "consiglio_risparmi", input: { importo: 600 } }] },
      { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ testo: "Sul conto hai 3,6 mesi.", totale: 600, voci: [{ nome: "Fondo di emergenza", euro: 250, motivo: "a" }, { nome: "Lungo termine", euro: 350, motivo: "b" }] }) }] }
    );
    const r = await answer(c, req);
    assert.equal(r.kind, "consiglio");
    assert.equal(r.totale, 600);
    assert.equal(c.calls[1].model, MODEL_ADVICE);
    assert.equal(c.calls[1].output_config.format.type, "json_schema");
    assert.equal(c.calls[1].fallbacks, "default");
    assert.match(c.calls[1].system, /Importo da dividere: 600 €/);
  });

  test("rifiuto del modello: messaggio semplice, nessun errore", async () => {
    const c = fake({ stop_reason: "refusal", content: [] });
    assert.equal((await answer(c, req)).kind, "testo");
  });
});
