/**
 * Passi della guida interattiva (pulsante "?" in alto) e calcolo della posizione del fumetto.
 * Nessun DOM qui: il file è importato anche dai test, che controllano che ogni bersaglio esista.
 *
 * Ogni passo: tab da aprire, selettore del bersaglio, `card: true` per evidenziare la scheda
 * che lo contiene, titolo e testo. Un bersaglio nascosto (es. nessun ciclo chiuso) viene saltato.
 */
export const TOUR_STEPS = [
  { tab: "oggi", target: "#hero", title: "Saldo del ciclo e quota di oggi",
    text: "La cifra grande è il saldo del ciclo: quello che resta da spendere fino al prossimo stipendio. Sotto trovi quanto puoi spendere oggi, cioè il saldo diviso per i giorni che mancano. Se una spesa grossa supera la quota di oggi, l'eccedenza viene spalmata sui giorni che restano." },
  { tab: "oggi", target: "#hourglass", title: "Budget del ciclo",
    text: "La barra mostra quanto del budget del ciclo hai già speso. La tacca segna dove dovresti essere oggi: se la barra la supera, stai spendendo più in fretta del previsto." },
  { tab: "oggi", target: "#btn-open-modal", title: "Registra una spesa",
    text: "Tocca il + al centro della barra per aggiungere una spesa o un'entrata. Puoi scrivere l'importo o dettarlo a voce." },
  { tab: "oggi", target: "#lc", card: true, title: "Andamento del ciclo",
    text: "Tocca e scorri il grafico per vedere il disponibile giorno per giorno. La linea a puntini è la stima fino a fine ciclo, con una fascia che mostra la forchetta fra il caso migliore e il peggiore." },
  { tab: "oggi", target: "#tile-rate", title: "Tasso di risparmio",
    text: "La parte delle entrate che hai davvero messo da parte, in media negli ultimi tre cicli chiusi: risparmio, PAC e obiettivi più quello che è avanzato, meno un eventuale disavanzo. È il numero che dice se stai migliorando nel tempo." },
  { tab: "oggi", target: "#tile-forecast", title: "Spesa prevista a fine ciclo",
    text: "Quanto spenderai in tutto il ciclo se continui così, con una forchetta e il margine rispetto allo spendibile. La stima tiene conto anche dei cicli passati e conta una volta sola le spese grosse e occasionali. \"Come è calcolata\" mostra il conto passo per passo." },
  { tab: "oggi", target: "#btn-mask", title: "Nascondi importi",
    text: "L'occhio sfoca tutte le cifre dell'app con un tocco, utile quando hai qualcuno accanto." },
  { tab: "oggi", target: "#section-spese-categoria", title: "Spese per categoria",
    text: "Dove vanno i soldi in questo ciclo. Tocca una categoria per vedere i suoi movimenti." },
  { tab: "oggi", target: "#tile-spendibile", title: "Composizione del ciclo",
    text: "Quanto puoi spendere in tutto il ciclo. Toccalo per vedere come si passa dallo stipendio allo spendibile: si tolgono spese fisse, risparmio, obiettivi ed eventuale debito del ciclo prima." },
  { tab: "oggi", target: "#tile-fund", title: "Fondo di emergenza",
    text: "Per quanti mesi potresti pagare spese fisse e spese di ogni giorno con la sola liquidità sui conti, se lo stipendio si fermasse. Un riferimento comune è tenere da 3 a 6 mesi. Si calcola dalla liquidità che inserisci nel foglio Patrimonio." },
  { tab: "oggi", target: "#tile-nw", title: "Patrimonio",
    text: "Tutto quello che hai (conti, investimenti, fondo pensione e TFR) meno i debiti. Toccalo una volta al mese e scrivi i saldi veri: vedrai la differenza rispetto al mese prima. I dati restano solo sul telefono." },

  { tab: "movimenti", target: ".stepper", title: "Scegli il ciclo",
    text: "Con le frecce passi da un ciclo all'altro. Ogni ciclo va da un accredito dello stipendio al successivo." },
  { tab: "movimenti", target: "#btn-open-summary", title: "Riepilogo del ciclo",
    text: "Com'è andato il ciclo scelto, se hai rispettato il risparmio e un consiglio per il prossimo." },
  { tab: "movimenti", target: "#mc", card: true, title: "Spesa giornaliera",
    text: "Una barra per ogni giorno del ciclo. Toccala per vedere quanto hai speso quel giorno." },
  { tab: "movimenti", target: "#trend-card", title: "Andamento dei cicli",
    text: "Le spese variabili degli ultimi cicli chiusi contro la media degli ultimi tre, e sotto ogni barra la percentuale delle entrate messa da parte. Compare dopo due cicli chiusi." },
  { tab: "movimenti", target: "#cycles-archive", title: "Cicli passati",
    text: "L'archivio dei cicli chiusi, con saldo e riepilogo di ognuno." },
  { tab: "movimenti", target: "#movimenti-filter-row", title: "Cerca e filtra",
    text: "Cerca per nota, categoria o importo ed esporta in CSV. Tocca un movimento per modificarlo, anche se è in un ciclo già chiuso: l'app ti mostra prima cosa cambia." },

  { tab: "fisse", target: "#plan-summary", title: "Il tuo piano",
    text: "Il riassunto di dove va lo stipendio prima ancora di spendere: fisse, risparmio, obiettivi e quello che resta." },
  { tab: "fisse", target: "#sub-stipendio", title: "Stipendio e ciclo",
    text: "Inizia da qui: inserisci data e importo dello stipendio. Puoi registrarne anche uno passato, l'app ricalcola il ciclo giusto." },
  { tab: "fisse", target: "#sub-risparmio", title: "Risparmio mensile",
    text: "Quanto vuoi mettere da parte ogni ciclo. Quando lo cambi scegli se vale da subito o dal prossimo ciclo." },
  { tab: "fisse", target: "#sub-fisse", title: "Spese fisse",
    text: "Affitto, rate e abbonamenti. Vengono messi da parte a inizio ciclo e registrati da soli il giorno dell'addebito." },
  { tab: "fisse", target: "#sub-pac", title: "PAC e obiettivi",
    text: "Piani di accumulo e obiettivi con una quota mensile protetta. Un obiettivo può anche essere coperto dal risparmio mensile." },
  { tab: "fisse", target: "#sub-limiti", title: "Limiti per categoria",
    text: "Un tetto di spesa per categoria: ti avvisa quando ti avvicini." },

  { tab: "oggi", target: "#utility-profile", title: "Menu e profilo",
    text: "L'ultima voce della barra in basso apre il Menu con aspetto, promemoria e backup." },
  { tab: "impostazioni", target: "#menu-aspetto", title: "Aspetto e modalità rapida",
    text: "Tema chiaro o scuro, modalità rapida senza categorie e il promemoria serale." },
  { tab: "impostazioni", target: "#menu-promemoria", title: "Promemoria serale",
    text: "Una notifica la sera, all'ora che scegli, per ricordarti di registrare le spese. Di solito arriva solo nei giorni in cui non hai registrato nulla; con \"Ogni sera\" arriva sempre. Serve APEX aggiunta alla schermata Home e il permesso alle notifiche." },
  { tab: "impostazioni", target: "#menu-dati", title: "Backup",
    text: "I dati restano solo su questo iPhone. Salva una copia in File o su iCloud Drive: se passano 7 giorni senza backup, te lo ricordo in Oggi." },
  { tab: "oggi", target: "#btn-help", title: "Tutto qui",
    text: "Puoi rivedere questa guida quando vuoi toccando il punto di domanda." },
];

/** Margine fra bersaglio, fumetto e bordi dello schermo. */
const GAP = 12;

/**
 * Dove mettere il fumetto alto `cardH` rispetto al riquadro evidenziato `spot` ({top, bottom}),
 * in uno schermo alto `vh` con le aree sicure `safeTop` e `safeBottom` (spazio per la tab bar).
 * Sotto se c'è posto, altrimenti sopra, altrimenti in basso sopra al bersaglio.
 */
export function placeTip(spot, cardH, vh, safeTop = 0, safeBottom = 0) {
  const minTop = safeTop + GAP;
  const maxBottom = vh - safeBottom - GAP;
  if (spot.bottom + GAP + cardH <= maxBottom) return { top: spot.bottom + GAP, side: "below" };
  if (spot.top - GAP - cardH >= minTop) return { top: spot.top - GAP - cardH, side: "above" };
  return { top: Math.max(minTop, maxBottom - cardH), side: "over" };
}

/** Il riquadro evidenziato, con un po' di aria intorno e tagliato ai bordi dello schermo. */
export function spotRect(rect, vh, pad = 6) {
  const top = Math.max(4, rect.top - pad);
  const bottom = Math.min(vh - 4, rect.bottom + pad);
  return { top, bottom, left: rect.left - pad, width: rect.width + pad * 2, height: Math.max(0, bottom - top) };
}

/** Indice del prossimo passo visibile nella direzione `dir` (1 o -1), oppure -1 se finiti. */
export function nextVisible(from, dir, isVisible, steps = TOUR_STEPS) {
  for (let i = from + dir; i >= 0 && i < steps.length; i += dir) if (isVisible(steps[i])) return i;
  return -1;
}
