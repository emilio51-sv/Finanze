/**
 * Genera la coppia di chiavi VAPID per il promemoria (una volta sola).
 *   node worker/genera-chiavi.mjs
 * Stampa la chiave pubblica (va in js/config.js e in wrangler.toml) e la privata in JWK
 * (va solo nel secret del Worker: non committarla mai).
 */
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const raw = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey));
const b64url = (u) => Buffer.from(u).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
console.log("VAPID_PUBLIC_KEY =", b64url(raw));
console.log("VAPID_PRIVATE_JWK (secret) =", JSON.stringify(await crypto.subtle.exportKey("jwk", privateKey)));
