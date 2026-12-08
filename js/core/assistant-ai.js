/**
 * Assistente di APEX: istruzioni, strumenti e lettura delle risposte dell'API Claude.
 *
 * Ognuno usa la propria chiave API, salvata solo sul suo telefono: le richieste vanno dal telefono
 * direttamente ad Anthropic (data/ai-client.js), senza passare da altri server. Il client arriva
 * da fuori, così questo modulo si prova in Node senza rete.
 *
 *   Claude Haiku 5.5   legge le spese scritte o dettate e risponde alle domande sui dati
 *   Claude Sonnet 5.5  consigli su come dividere i risparmi (Haiku lo chiama con lo strumento consiglio_risparmi)
 */

export const MODEL_FAST = "claude-haiku-5-5";
export const MODEL_ADVICE = "claude-sonnet-5-5";
export const MAX_TEXT = 1500;

/**
 * Prezzi in dollari per milione di token (input, output), da platform.claude.com/pricing.
 * Servono a stimare la spesa: il dato ufficiale resta quello della Console.
 */
export const PRICES = {
  "claude-haiku-5-5": [0.1, 0.5],
  "claude-sonnet-5-5": [2, 10],
  "claude-sonnet-5": [2, 10],
  "claude-opus-5-5": [4, 20]
};

/** Costo di una risposta in milionesimi di dollaro, dai token che l'API dichiara in `usage`. */
export function costMicros(model, usage) {
  if (!usage) return 0;
  const key = Object.keys(PRICES).find((k) => String(model || "").startsWith(k)) || MODEL_ADVICE;
  const [pin, pout] = PRICES[key];
  const inTok = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25 + (usage.cache_read_input_tokens || 0) * 0.1;
  return Math.round(inTok * pin + (usage.output_tokens || 0) * pout);
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Conversazione per l'API: testo pulito, turni dello stesso ruolo uniti, si parte e si finisce con una domanda. */
export function toApiMessages(turns) {
  const out = [];
  for (const t of turns || []) {
    if (!isObj(t) || (t.role !== "user" && t.role !== "assistant") || typeof t.text !== "string") continue;
    const text = t.text.trim().slice(0, MAX_TEXT);
    if (!text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.role === t.role) prev.content += "\n" + text;
    else out.push({ role: t.role, content: text });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out.length && out[out.length - 1].role === "user" ? out : null;
}

const CATEGORIES_NOTE = (ctx) => (Array.isArray(ctx.categorie) ? ctx.categorie.map((c) => `${c.id} (${c.nome})`).join(", ") : "varie");

const dataBlock = (req) =>
  `<dati>\n${JSON.stringify(req.context)}\n</dati>` +
  (req.about ? `\n<su_di_me>\n${req.about}\n</su_di_me>` : "");

export const FAST_SYSTEM = `Sei l'assistente personale dentro APEX, un'app che aiuta una persona a gestire i soldi del ciclo di stipendio (da un accredito al successivo).
Rispondi sempre in italiano, con frasi brevi e semplici, come a un amico. Importi nel formato 1.234,56 €.
Usa solo i numeri che trovi in <dati> (e le note in <su_di_me>, se ci sono). Se un dato manca, dillo: non inventare mai.

Cosa fai:
1. Se la persona descrive una o più spese o entrate da registrare (per esempio "caffè 1,30", "pieno 60 ieri", "cena 45 diviso in due", "rimborso 30 entrata"), chiama lo strumento proponi_movimenti. Calcola le date relative rispetto a "oggi" dei dati. Scegli la categoria fra quelle elencate; se sei in dubbio usa "varie". "Diviso in due" vuol dire metà importo. La descrizione è breve, con la maiuscola (es. "Caffè", "Pieno"). L'app chiede conferma prima di salvare.
2. Se chiede come dividere, allocare, investire o mettere da parte i risparmi, quanto tenere per le emergenze, se versare di più nel fondo pensione o nel PAC, chiama lo strumento consiglio_risparmi e non rispondere tu.
3. Per le domande sui suoi dati rispondi in massimo 4 frasi, con i numeri giusti presi dai dati. Metti in **grassetto** solo i numeri chiave. Niente elenchi lunghi, niente titoli.

Limiti: non sposti soldi e non esegui operazioni. Non consigli singoli titoli, fondi, ETF o criptovalute e non dici quando comprare o vendere. Se ti chiedono qualcosa che non riguarda i loro soldi, rispondi in una frase e riporta la conversazione su APEX.

Come leggere <dati>: gli importi sono in euro. "ciclo" è il ciclo in corso; "spendibile_rimasto" è quanto resta da spendere nel ciclo; "quota_oggi" è quanto si può spendere oggi; "ritmo" positivo vuol dire che si è in anticipo (spende meno del previsto), negativo sopra il previsto. "movimenti" sono righe [data, importo, categoria, descrizione, tipo] del ciclo in corso e dei due precedenti; "cicli_chiusi" hanno i totali per categoria. "conto" sono i soldi sul conto stimati oggi e "mesi_coperti" per quanti mesi coprono le spese.`;

export const ADVICE_SYSTEM = `Sei l'assistente personale dentro APEX. Qui dai indicazioni generali su come dividere i risparmi del mese, partendo solo dai numeri in <dati> e dalle note in <su_di_me>.
Scrivi in italiano semplice, frasi brevi, importi interi in euro.

Ordine delle priorità da seguire, saltando quelle già a posto:
1. Se il ciclo chiude in rosso o c'è un debito riportato, prima si copre quello.
2. Fondo di emergenza sul conto: da 3 a 6 mesi di spese ("mesi_coperti" e "spesa_mensile_tipo" nei dati). Sotto 3 mesi è la priorità; fra 3 e 6 cresce con una parte; oltre 6 non serve aggiungere.
3. Spese note nei prossimi 12 mesi (spese fisse trimestrali o annuali, obiettivi con scadenza): una quota al mese per non pesare su un solo ciclo.
4. Previdenza complementare, se la persona ha un fondo pensione: un versamento extra è deducibile entro i limiti di legge. Non citare cifre di legge.
5. Investimento a lungo termine, diversificato, solo per soldi che non servono per almeno 5 anni; tieni conto di PAC già attivi.

Regole: non nominare prodotti, fondi, titoli, ETF specifici o piattaforme da scegliere; non fare previsioni sui mercati e non dire quando comprare. Non promettere rendimenti. Usa solo i dati: se un numero importante manca (per esempio i soldi sul conto), dillo nel testo e proponi comunque una divisione prudente.
L'importo da dividere è quello chiesto dalla persona; se non lo dice usa "risparmio_mensile" dei dati.
Le voci devono sommare esattamente all'importo da dividere, da 2 a 5 voci, in ordine di importanza. Il motivo di ogni voce sta in una frase sotto le 110 lettere, con un numero concreto quando c'è.
Il testo introduttivo è di 1 o 2 frasi e spiega il punto di partenza (per esempio quanti mesi di spese copre il conto). Non aggiungere avvertenze: l'app mostra già che sono indicazioni generali.`;

const MONEY = { type: "number", description: "Importo in euro, positivo, es. 1.3 per 1,30 €" };

export function fastTools(context) {
  const ids = Array.isArray(context.categorie) && context.categorie.length ? context.categorie.map((c) => String(c.id)) : ["varie"];
  return [
    {
      name: "proponi_movimenti",
      description: `Propone all'app uno o più movimenti da registrare, che la persona conferma con un tocco. Categorie: ${CATEGORIES_NOTE(context)}.`,
      strict: true,
      input_schema: {
        type: "object",
        properties: {
          testo: { type: "string", description: "Una frase breve da mostrare sopra le schede, es. \"Ho capito due spese. Controlla e registra:\"" },
          movimenti: {
            type: "array",
            items: {
              type: "object",
              properties: {
                tipo: { type: "string", enum: ["uscita", "entrata"] },
                importo: MONEY,
                categoria: { type: "string", enum: ids },
                data: { type: "string", description: "AAAA-MM-GG" },
                descrizione: { type: "string" }
              },
              required: ["tipo", "importo", "categoria", "data", "descrizione"],
              additionalProperties: false
            }
          }
        },
        required: ["testo", "movimenti"],
        additionalProperties: false
      }
    },
    {
      name: "consiglio_risparmi",
      description: "Passa la domanda all'esperto di risparmio quando la persona chiede come dividere, allocare o investire i risparmi, quanto tenere per le emergenze o se versare di più in previdenza o nel PAC.",
      strict: true,
      input_schema: {
        type: "object",
        properties: { importo: { type: ["number", "null"], description: "Importo da dividere se la persona lo dice, altrimenti null" } },
        required: ["importo"],
        additionalProperties: false
      }
    }
  ];
}

export const ADVICE_SCHEMA = {
  type: "object",
  properties: {
    testo: { type: "string" },
    totale: { type: "integer" },
    voci: {
      type: "array",
      items: {
        type: "object",
        properties: { nome: { type: "string" }, euro: { type: "integer" }, motivo: { type: "string" } },
        required: ["nome", "euro", "motivo"],
        additionalProperties: false
      }
    }
  },
  required: ["testo", "totale", "voci"],
  additionalProperties: false
};

const REFUSED = "Su questo non posso aiutarti. Prova a chiedere in un altro modo.";
const textOf = (content) => content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();

/** Movimenti proposti dal modello, ripuliti: importi in centesimi, date e categorie valide. */
export function cleanProposals(list, context) {
  const ids = new Set((context.categorie || []).map((c) => String(c.id)));
  const out = [];
  for (const m of Array.isArray(list) ? list.slice(0, 8) : []) {
    if (!isObj(m)) continue;
    const cents = Math.round(Number(m.importo) * 100);
    if (!Number.isFinite(cents) || cents <= 0 || cents > 100_000_000) continue;
    const type = m.tipo === "entrata" ? "income" : "expense";
    const date = DATE_RE.test(m.data || "") ? m.data : context.oggi;
    const note = String(m.descrizione || "").trim().slice(0, 40);
    const p = { type, amountCents: cents, date, note };
    if (type === "expense") p.categoryId = ids.has(String(m.categoria)) ? String(m.categoria) : "varie";
    out.push(p);
  }
  return out;
}

/** Consiglio di Sonnet ripulito: le voci sommano al totale (eventuale resto sull'ultima). */
export function cleanAdvice(obj) {
  if (!isObj(obj) || !Array.isArray(obj.voci)) return null;
  const voci = obj.voci
    .filter((v) => isObj(v) && typeof v.nome === "string" && Number.isFinite(v.euro) && v.euro > 0)
    .slice(0, 5)
    .map((v) => ({ nome: v.nome.trim().slice(0, 40), euro: Math.round(v.euro), motivo: String(v.motivo || "").trim().slice(0, 160) }));
  if (!voci.length) return null;
  return { testo: String(obj.testo || "").trim(), voci, totale: voci.reduce((a, v) => a + v.euro, 0) };
}

/**
 * Risponde a una richiesta già ripulita.
 * @returns {Promise<{kind:"spese",text,spese}|{kind:"consiglio",text,voci,totale}|{kind:"testo",text}>}
 */
export async function answer(client, req) {
  const cost = { micros: 0 };
  const reply = await reply_(client, req, cost);
  return Object.defineProperty(reply, "costMicros", { value: cost.micros, enumerable: false });
}

async function reply_(client, req, cost) {
  const system = `${FAST_SYSTEM}\n\nCategorie: ${CATEGORIES_NOTE(req.context)}.\n\n${dataBlock(req)}`;
  const fast = await client.messages.create({
    model: MODEL_FAST,
    max_tokens: 4000,
    system,
    tools: fastTools(req.context),
    messages: req.messages
  });
  cost.micros += costMicros(fast.model || MODEL_FAST, fast.usage);
  if (fast.stop_reason === "refusal") return { kind: "testo", text: REFUSED };

  const tool = fast.content.find((b) => b.type === "tool_use");
  if (tool && tool.name === "proponi_movimenti") {
    const spese = cleanProposals(tool.input?.movimenti, req.context);
    if (!spese.length) return { kind: "testo", text: "Non ho capito l'importo. Riprova, per esempio: \"caffè 1,30\"." };
    return { kind: "spese", text: String(tool.input?.testo || "").trim() || "Controlla e registra:", spese };
  }
  if (tool && tool.name === "consiglio_risparmi") return advise(client, req, tool.input?.importo, cost);
  return { kind: "testo", text: textOf(fast.content) || "Non ho una risposta. Prova a chiedere in un altro modo." };
}

async function advise(client, req, amount, cost) {
  const ask = Number.isFinite(amount) && amount > 0 ? `\n\nImporto da dividere: ${Math.round(amount)} €.` : "";
  const res = await client.beta.messages.create({
    model: MODEL_ADVICE,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: ADVICE_SCHEMA } },
    system: `${ADVICE_SYSTEM}\n\n${dataBlock(req)}${ask}`,
    messages: req.messages
  });
  cost.micros += costMicros(res.model || MODEL_ADVICE, res.usage);
  if (res.stop_reason === "refusal") return { kind: "testo", text: REFUSED };
  let parsed = null;
  try { parsed = JSON.parse(textOf(res.content)); } catch (e) { parsed = null; }
  const advice = cleanAdvice(parsed);
  if (!advice) return { kind: "testo", text: "Non sono riuscito a preparare il consiglio. Riprova tra poco." };
  return { kind: "consiglio", text: advice.testo, voci: advice.voci, totale: advice.totale };
}
