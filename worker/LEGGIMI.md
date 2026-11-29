# Promemoria serale: server push

L'app non ha un server, ma una notifica alle 21 ad app chiusa può arrivare solo da un server push.
Questo è un Cloudflare Worker minimo (piano gratuito) che:

- conserva **solo** l'iscrizione push del telefono, l'ora scelta, il fuso orario e il giorno dell'ultima registrazione;
- ogni 15 minuti manda il promemoria a chi è all'ora giusta, **una volta al giorno**, e **non lo manda** se quel giorno hai già registrato qualcosa (l'app avvisa il server con la sola data, mai importi o movimenti).

## Attivarlo (circa 10 minuti, una volta sola)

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
6. In `js/config.js` dell'app inserisci quell'indirizzo in `PUSH_SERVER_URL` e la chiave pubblica in `VAPID_PUBLIC_KEY`, alza `CACHE` in `sw.js` e pubblica l'app.
7. Sull'iPhone (iOS 16.4 o successivo, app aggiunta alla schermata Home): Menu → Promemoria serale → attiva e consenti le notifiche.

## Note

- Se cambi telefono o revochi le notifiche, il server cancella da solo l'iscrizione scaduta.
- Il promemoria arriva senza contenuto: il testo lo scrive il service worker dell'app.
- Costo: il piano gratuito di Workers e KV basta ampiamente per un utente.
