# Promemoria serale: server push

L'app non ha un server, ma una notifica alle 21 ad app chiusa può arrivare solo da un server push.
Questo è un Cloudflare Worker minimo (piano gratuito) che:

- conserva **solo** l'iscrizione push del telefono, l'ora scelta, il fuso orario, la scelta "Ogni sera" e il giorno dell'ultima registrazione;
- ogni 15 minuti manda il promemoria a chi è all'ora giusta, **una volta al giorno**, e **non lo manda** se quel giorno hai già registrato qualcosa (salvo "Ogni sera" attivo in Menu) (l'app avvisa il server con la sola data, mai importi o movimenti).

## Attivarlo dall'iPhone, senza computer

1. Cloudflare (account gratuito): Profilo → API Tokens → Create Token → modello **Edit Cloudflare Workers** → Continue → Create. Copia il token.
2. Sempre su Cloudflare copia l'**Account ID** (Workers & Pages, colonna a destra; oppure dal menu dell'account).
3. GitHub, repository Finanze → Settings → Secrets and variables → Actions → New repository secret:
   `CLOUDFLARE_API_TOKEN` (il token) e `CLOUDFLARE_ACCOUNT_ID` (l'id).
4. Actions → **Attiva promemoria** → Run workflow. In un paio di minuti pubblica il server e salva su main la configurazione.

## Attivarlo con un comando dal computer

Serve un account Cloudflare gratuito e Node.js sul Mac. Dalla cartella del repository:

```sh
npm run promemoria
```

Si apre il browser per l'accesso a Cloudflare; poi lo script crea l'archivio, genera le chiavi, pubblica il Worker,
salva la chiave privata come secret e scrive in `js/config.js` l'indirizzo del server e la chiave pubblica.
Restano da pubblicare `js/config.js`, `sw.js` e `worker/wrangler.toml` (contengono solo valori pubblici).
La chiave privata resta in `worker/.chiavi.json`, che git ignora: non condividerla.

## Attivarlo a mano (circa 10 minuti, una volta sola)

1. Crea un account gratuito su Cloudflare e installa Node.js sul Mac.
2. Nella cartella `worker/` del repository:
   ```sh
   node genera-chiavi.mjs
   npx wrangler login
   npx wrangler kv namespace create SUBS
   ```
3. In `wrangler.toml` incolla: l'`id` del namespace, la `VAPID_PUBLIC_KEY` e un contatto in `VAPID_SUBJECT` (per esempio `mailto:` seguito da un tuo indirizzo).
4. Salva la chiave privata come secret (non va mai nel repository):
   ```sh
   npx wrangler secret put VAPID_PRIVATE_JWK
   ```
   e incolla il JSON stampato da `genera-chiavi.mjs`.
5. Pubblica: `npx wrangler deploy`. Annota l'indirizzo che stampa (es. `https://finanze-promemoria.<tuo-nome>.workers.dev`).
6. In `js/config.js` dell'app inserisci quell'indirizzo in `PUSH_SERVER_URL` e la chiave pubblica in `VAPID_PUBLIC_KEY`, esegui `npm run sw` e pubblica l'app.
7. Sull'iPhone (iOS 16.4 o successivo, app aggiunta alla schermata Home): Menu → Promemoria serale → attiva e consenti le notifiche.

## Note

- Se cambi telefono o revochi le notifiche, il server cancella da solo l'iscrizione scaduta.
- Il promemoria arriva senza contenuto: il testo (con il ritmo del ciclo) lo scrive il service worker dell'app, dai dati che restano sul telefono.
- Costo: il piano gratuito di Workers e KV basta ampiamente per un utente.

# Assistente personale (facoltativo)

Lo stesso server risponde anche all'assistente AI di APEX (percorso `POST /ai`), ma **solo a chi manda il codice personale**.
Nell'app la funzione è nascosta: si sblocca toccando 5 volte la riga "Ciclo attuale" nel Menu e scrivendo il codice.
Il telefono lo ricorda in una chiave a parte, fuori dai dati e dai backup. Senza codice il server risponde 401 e non spende nulla.

- **Claude Haiku 5.5** legge le spese scritte o dettate ("caffè 1,30", "pieno 60 ieri") e risponde alle domande sui dati.
- **Claude Sonnet 5.5** dà indicazioni generali su come dividere i risparmi (fondo di emergenza, spese in arrivo, previdenza, lungo termine), senza nominare prodotti né dire quando comprare.
- Le spese proposte si salvano solo dopo il tocco su Registra, con Annulla.
- All'API Claude arrivano solo i numeri che servono: ciclo in corso, spese fisse, obiettivi, soldi sul conto, totali degli ultimi 3 cicli chiusi e movimenti del ciclo in corso e dei due precedenti (data, importo, categoria, descrizione). Mai foto, impostazioni o iscrizioni push.
- Limiti: al massimo 150 richieste al giorno; dopo 20 codici sbagliati in un giorno il server smette di provare fino al giorno dopo.

## Attivarlo (una volta)

1. Su [platform.claude.com](https://platform.claude.com) crea un account, aggiungi un po' di credito e imposta un limite di spesa mensile (Settings → Limits). Poi API Keys → Create Key e copia la chiave.
2. Inventa un codice personale di almeno 12 caratteri.
3. GitHub, repository Finanze → Settings → Secrets and variables → Actions → New repository secret:
   `ANTHROPIC_API_KEY` (la chiave) e `APEX_CODICE_AI` (il codice).
4. Actions → **Attiva promemoria** → Run workflow: ripubblica il server e salva i due secret anche lì.
5. Nell'app: Menu → tocca 5 volte "Ciclo attuale" → scrivi il codice → Attiva. In alto compare il tasto ✦.

Chiave e codice non vanno mai nel repository: stanno solo nei secret di GitHub e del Worker.
Per cambiare codice aggiorna `APEX_CODICE_AI` e rilancia il workflow; per spegnere l'assistente su un telefono c'è "Disattiva su questo iPhone" nello stesso foglio.
