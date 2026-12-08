/**
 * Assistente personale (solo su un telefono, con il codice personale).
 *
 * Nascosto a tutti: il tasto ✦ in alto compare solo dopo aver scritto il codice giusto, che si apre
 * toccando 5 volte la riga "Ciclo attuale" nel Menu. Il codice resta sul telefono (data/assistant-access.js)
 * e il server risponde solo a chi lo manda. Le spese proposte si salvano solo dopo il tocco su Registra.
 */
import { $ } from "./dom.js";
import { ctx } from "./context.js";
import { openSheet, closeAllModals, onSheetsClosed } from "./sheets.js";
import { PUSH_SERVER_URL } from "../config.js";
import { readAiAccess, writeAiAccess } from "../data/assistant-access.js";
import { buildAiContext, historyForServer, proposalToTx, describeReply, richText } from "../core/assistant.js";
import { formatValuta } from "../core/money.js";
import { toLocalDateString, parseLocalDateString } from "../core/dates.js";
import { ICONS, catColor, blockColors } from "./icons.js";
import { notifyLogged } from "./reminder.js";
import { isInClosedCycle, rebuildSnapshots } from "../core/closed.js";

const ICON = {
  pen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>`,
  ask: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5.4A8.5 8.5 0 1 1 21 12z"/></svg>`,
  pie: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3v9l6.5 6"/></svg>`,
  info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`
};
const SUGGESTIONS = [
  { icon: "pen", text: "«caffè 1,30» · «pieno 60 ieri»", tag: "Registra", fill: "" },
  { icon: "ask", text: "Quanto ho speso in svago rispetto al solito?" },
  { icon: "pie", text: "Come divido i risparmi di questo mese?" }
];
const ALLOC_COLORS = ["var(--ok-f)", "var(--ink)", "#F59E0B", "var(--bars)", "#3B82F6"];

let turns = [];          /* { role, text } per il server */
let busy = false;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const serverUrl = () => (PUSH_SERVER_URL || "").replace(/\/$/, "");

async function callServer(body) {
  if (!serverUrl()) throw Object.assign(new Error("server"), { status: 0 });
  const res = await fetch(serverUrl() + "/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok) throw Object.assign(new Error(data?.error || "server"), { status: res.status });
  return data;
}

function errorText(e) {
  if (!navigator.onLine) return "Sei offline. Quando torna la connessione riprova; intanto puoi registrare dal +.";
  if (e.status === 401) return "Il codice non è più valido. Inseriscilo di nuovo toccando 5 volte «Ciclo attuale» nel Menu.";
  if (e.status === 429) return "Per oggi l'assistente ha risposto abbastanza. Riprova domani.";
  if (e.status === 503) return "L'assistente non è ancora configurato sul server.";
  return "Non riesco a raggiungere l'assistente. Riprova tra poco.";
}

/* ---------- tasto in alto ---------- */
export function renderAssistantButton() {
  $("#btn-ai").classList.toggle("hidden", !readAiAccess());
}

/* ---------- conversazione ---------- */
function log() { return $("#ai-log"); }
function scrollDown() { const l = log(); l.scrollTop = l.scrollHeight; }

function renderHello() {
  log().innerHTML = `<div class="ai-hello"><h3>Ciao.<br>Cosa ti serve?</h3><p>Scrivi una spesa come la diresti a voce, o fai una domanda sui tuoi soldi.</p>
    <div class="ai-sug">${SUGGESTIONS.map((s, i) => `<button type="button" data-sug="${i}">${ICON[s.icon]}<span>${esc(s.text)}</span>${s.tag ? `<i>${s.tag}</i>` : ""}</button>`).join("")}</div></div>`;
  log().querySelectorAll("[data-sug]").forEach((b) => b.addEventListener("click", () => {
    const s = SUGGESTIONS[Number(b.dataset.sug)];
    if (s.fill === "") { $("#ai-input").focus(); return; }
    send(s.text);
  }));
}

function addMine(text) {
  log().querySelector(".ai-hello")?.remove();
  const d = document.createElement("div");
  d.className = "ai-me"; d.textContent = text;
  log().append(d);
}

function addText(html, cls = "") {
  const d = document.createElement("div");
  d.className = `ai-it ${cls}`.trim(); d.innerHTML = html;
  log().append(d);
  return d;
}

function dayLabel(dateStr) {
  const today = toLocalDateString(new Date());
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (dateStr === today) return "oggi";
  const d = parseLocalDateString(dateStr).toLocaleDateString("it-IT", { day: "numeric", month: "short" });
  return dateStr === toLocalDateString(y) ? `ieri, ${d}` : d;
}

function txCard(tx) {
  const cats = ctx.store.data.categories;
  const cat = cats.find((c) => c.id === tx.categoryId);
  const isIncome = tx.type === "income";
  const color = isIncome ? null : blockColors(catColor(cat?.key || tx.categoryId));
  const icon = isIncome ? ICONS.income : (ICONS[cat?.key || tx.categoryId] || ICONS.varie);
  const what = isIncome ? "Entrata extra" : (cat?.nome || "Varie");
  return `<button type="button" class="ai-card ai-tx" aria-label="Modifica ${esc(tx.note || what)}">
    <span class="ic" style="${isIncome ? "background:var(--ok-f);color:#fff" : `background:${color.bg};color:${color.ink}`}">${icon}</span>
    <div><b>${esc(tx.note || what)}</b><small>${esc(what)} · ${dayLabel(tx.date)}</small></div>
    <span class="money ${isIncome ? "pos" : ""}">${isIncome ? "+" : ""}${formatValuta(tx.amountCents)}</span></button>`;
}

function renderProposals(reply) {
  const { store } = ctx;
  const today = toLocalDateString(new Date());
  let list = reply.spese.map((p) => proposalToTx(p, store.data.categories, today)).filter(Boolean);
  addText(richText(reply.text));
  const box = document.createElement("div");
  box.className = "ai-props";
  log().append(box);

  const draw = () => {
    if (!list.length) { box.innerHTML = `<p class="ai-muted">Nessuna spesa da registrare.</p>`; return; }
    box.innerHTML = `${list.map(txCard).join("")}
      <p class="ai-muted">Tocca una spesa per cambiarla.</p>
      <div class="ai-acts"><button type="button" class="btn btn-primary" data-save>${list.length === 1 ? "Registra" : `Registra ${list.length} ${list.every((t) => t.type === "income") ? "entrate" : "spese"}`}</button></div>`;
    box.querySelectorAll(".ai-tx").forEach((b, i) => b.addEventListener("click", () => {
      const tx = list[i];
      list = list.filter((_, j) => j !== i);
      draw();
      ctx.actions.openTxModal({ ...tx, id: "" }, { asNew: true });
    }));
    box.querySelector("[data-save]").addEventListener("click", () => {
      const saved = list;
      list = [];
      saveAll(saved, box);
    });
  };
  draw();
}

function saveAll(list, box) {
  const { store, actions } = ctx;
  const today = toLocalDateString(new Date());
  const base = Date.now();
  const touchesClosed = list.some((t) => isInClosedCycle(store.data, t.date, new Date()));
  const resync = () => { if (touchesClosed) store.setSnapshots(rebuildSnapshots(store.data, new Date())); };
  const ids = list.map((tx, i) => {
    const id = crypto.randomUUID ? crypto.randomUUID() : `tx_${base}_${i}`;
    store.addTx({ ...tx, id, createdAt: base + i });
    return id;
  });
  resync();
  if (list.some((t) => t.date === today)) notifyLogged();
  try { navigator.vibrate && navigator.vibrate(10); } catch (e) { /* non supportato */ }
  actions.renderAll();
  const total = list.filter((t) => t.type === "expense").reduce((a, t) => a + t.amountCents, 0);
  box.innerHTML = `<p class="ai-done">${ICON.check}<span>${list.length === 1 ? "Registrata" : `Registrate ${list.length}`}${total ? ` · ${formatValuta(total)}` : ""}</span></p>`;
  actions.showToast(`${list.length === 1 ? "1 movimento registrato" : `${list.length} movimenti registrati`}`, () => {
    ids.forEach((id) => store.removeTx(id));
    resync();
    box.innerHTML = `<p class="ai-muted">Annullato.</p>`;
    actions.renderAll();
  });
}

function renderAdvice(reply) {
  const total = reply.voci.reduce((a, v) => a + v.euro, 0) || 1;
  if (reply.text) addText(richText(reply.text));
  const card = document.createElement("div");
  card.className = "ai-card";
  card.innerHTML = `<div class="ai-alloc">
    <div class="stack" aria-hidden="true">${reply.voci.map((v, i) => `<i style="flex:${v.euro};background:${ALLOC_COLORS[i % ALLOC_COLORS.length]}"></i>`).join("")}</div>
    ${reply.voci.map((v, i) => `<div class="r"><b><span class="dot" style="background:${ALLOC_COLORS[i % ALLOC_COLORS.length]}"></span>${esc(v.nome)}</b><span class="money">${formatValuta(v.euro * 100).replace(",00", "")}</span><small>${esc(v.motivo)} <span class="sr-only">(${Math.round((v.euro / total) * 100)}%)</span></small></div>`).join("")}
    </div><p class="ai-note">${ICON.info}<span>Indicazioni generali sui tuoi numeri, non consulenza personalizzata. Non indico prodotti né il momento per comprare.</span></p>`;
  log().append(card);
}

async function send(text) {
  const access = readAiAccess();
  const q = String(text || "").trim();
  if (!q || busy || !access) return;
  busy = true;
  $("#ai-input").value = "";
  syncSend();
  addMine(q);
  turns.push({ role: "user", text: q });
  const typing = addText(`<span class="ai-typing" aria-label="Sto scrivendo"><i></i><i></i><i></i></span>`);
  scrollDown();
  try {
    const reply = await callServer({
      code: access.code, about: access.about,
      messages: historyForServer(turns),
      context: buildAiContext(ctx.store.data, new Date())
    });
    typing.remove();
    if (reply.kind === "spese" && Array.isArray(reply.spese)) renderProposals(reply);
    else if (reply.kind === "consiglio" && Array.isArray(reply.voci)) renderAdvice(reply);
    else addText(richText(reply.text || "Non ho una risposta."));
    turns.push({ role: "assistant", text: describeReply(reply) });
  } catch (e) {
    typing.remove();
    turns.pop();
    addText(`<p>${esc(errorText(e))}</p>`, "ai-err");
  } finally {
    busy = false;
    syncSend();
    scrollDown();
  }
}

function syncSend() { $("#ai-send").disabled = busy || !$("#ai-input").value.trim(); }

/* ---------- dettatura ---------- */
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function stopMic() { if (rec) { try { rec.abort(); } catch (e) { /* già fermo */ } rec = null; } $("#ai-mic").classList.remove("listening"); }
function toggleMic() {
  if (!SpeechRecognition) { $("#ai-input").placeholder = "Usa il microfono della tastiera"; $("#ai-input").focus(); return; }
  if (rec) { stopMic(); return; }
  rec = new SpeechRecognition();
  rec.lang = "it-IT";
  rec.interimResults = false;
  rec.onresult = (ev) => { const t = ev.results[0]?.[0]?.transcript || ""; $("#ai-input").value = t; syncSend(); if (t) send(t); };
  rec.onend = () => { $("#ai-mic").classList.remove("listening"); rec = null; };
  rec.onerror = () => stopMic();
  $("#ai-mic").classList.add("listening");
  try { rec.start(); } catch (e) { stopMic(); }
}

/* ---------- apertura e codice ---------- */
export function openAssistant() {
  if (!readAiAccess()) return;
  if (!turns.length) renderHello();
  syncSend();
  openSheet($("#modal-ai"));
  scrollDown();
}

function openCodeSheet() {
  const access = readAiAccess();
  $("#ai-code-input").value = "";
  $("#ai-about").value = access?.about || "";
  $("#ai-code-input").placeholder = access ? "Già attivo: lascia vuoto per tenerlo" : "";
  $("#ai-code-off").classList.toggle("hidden", !access);
  $("#ai-code-save").textContent = access ? "Salva" : "Attiva";
  showCodeMsg("");
  openSheet($("#modal-ai-code"));
}

function showCodeMsg(text, ok = false) {
  const m = $("#ai-code-msg");
  m.classList.toggle("hidden", !text);
  m.classList.toggle("ok", ok);
  m.innerHTML = text ? `${ok ? ICON.check : ""}<span>${esc(text)}</span>` : "";
}

async function saveCode(e) {
  e.preventDefault();
  const prev = readAiAccess();
  const code = $("#ai-code-input").value.trim() || prev?.code || "";
  const about = $("#ai-about").value.trim();
  if (!code) { showCodeMsg("Scrivi il codice."); return; }
  const btn = $("#ai-code-save");
  btn.disabled = true;
  try {
    await callServer({ code, check: true });
    writeAiAccess({ code, about });
    renderAssistantButton();
    showCodeMsg("Codice giusto. Assistente attivo su questo iPhone.", true);
    $("#ai-code-off").classList.remove("hidden");
    setTimeout(closeAllModals, 1100);
  } catch (err) {
    showCodeMsg(err.status === 401 ? "Codice non valido." : errorText(err));
  } finally { btn.disabled = false; }
}

function turnOff() {
  writeAiAccess(null);
  turns = [];
  renderAssistantButton();
  closeAllModals();
  ctx.actions.showToast("Assistente disattivato su questo iPhone");
}

/** 5 tocchi in 3 secondi sulla riga del ciclo nel Menu aprono il codice. */
function secretTaps(el) {
  let n = 0, t0 = 0;
  el.addEventListener("click", () => {
    const now = Date.now();
    if (now - t0 > 3000) { n = 0; t0 = now; }
    if (++n >= 5) { n = 0; openCodeSheet(); }
  });
}

export function initAssistant() {
  renderAssistantButton();
  $("#btn-ai").addEventListener("click", openAssistant);
  $("#ai-form").addEventListener("submit", (e) => { e.preventDefault(); send($("#ai-input").value); });
  $("#ai-input").addEventListener("input", syncSend);
  $("#ai-mic").addEventListener("click", toggleMic);
  $("#ai-code-form").addEventListener("submit", saveCode);
  $("#ai-code-off").addEventListener("click", turnOff);
  secretTaps($("#menu-cycle"));
  onSheetsClosed(stopMic);
}
