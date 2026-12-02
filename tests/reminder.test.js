import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { shouldNotify, cleanSubscription, isPushEndpoint, localNow } from "../worker/logic.js";
import { migrate } from "../js/data/migrate.js";
import { richData, NOW } from "./fixtures.js";

const sub = (o) => ({ endpoint: "https://web.push.apple.com/abc", keys: null, hour: 21, timeZone: "Europe/Rome", lastLogged: null, lastSent: null, ...o });
/* 28 novembre 2026: a Roma è UTC+1, quindi le 21 locali sono le 20 UTC */
const at = (h, m = 0) => new Date(Date.UTC(2026, 10, 28, h, m));

describe("promemoria serale (server)", () => {
  test("ora locale nel fuso dell'utente", () => {
    assert.deepEqual(localNow(at(20, 10), "Europe/Rome"), { date: "2026-11-28", hour: 21 });
    assert.deepEqual(localNow(at(23, 30), "Europe/Rome"), { date: "2026-11-29", hour: 0 });
  });

  test("solo all'ora scelta, una volta, e mai se oggi hai registrato", () => {
    assert.equal(shouldNotify(sub(), at(20, 15)), true);
    assert.equal(shouldNotify(sub(), at(19, 45)), false);
    assert.equal(shouldNotify(sub({ lastSent: "2026-11-28" }), at(20, 30)), false);
    assert.equal(shouldNotify(sub({ lastLogged: "2026-11-28" }), at(20, 15)), false);
    assert.equal(shouldNotify(sub({ lastLogged: "2026-11-27" }), at(20, 15)), true);
  });

  test("con \"ogni sera\" arriva anche se oggi hai registrato, sempre una volta sola", () => {
    assert.equal(shouldNotify(sub({ always: true, lastLogged: "2026-11-28" }), at(20, 15)), true);
    assert.equal(shouldNotify(sub({ always: true, lastSent: "2026-11-28" }), at(20, 30)), false);
    assert.equal(cleanSubscription({ subscription: { endpoint: "https://web.push.apple.com/x" }, always: "sì" }).always, false);
    assert.equal(cleanSubscription({ subscription: { endpoint: "https://web.push.apple.com/x" }, always: true }).always, true);
  });

  test("accetta solo servizi push veri e ripulisce l'iscrizione", () => {
    assert.equal(isPushEndpoint("https://web.push.apple.com/x"), true);
    assert.equal(isPushEndpoint("https://evil.example/x"), false);
    assert.equal(isPushEndpoint("http://fcm.googleapis.com/x"), false);
    assert.equal(cleanSubscription({ subscription: { endpoint: "https://evil.example" } }), null);
    const s = cleanSubscription({ subscription: { endpoint: "https://web.push.apple.com/x", keys: { p256dh: "a", auth: "b" } }, hour: 40, timeZone: "Marte/Base" });
    assert.deepEqual([s.hour, s.timeZone, s.lastSent], [21, "Europe/Rome", null]);
  });
});

describe("v10: impostazioni del promemoria", () => {
  test("spento di default alle 21, valori non validi ripuliti", () => {
    assert.deepEqual(migrate(richData(), NOW).data.settings.reminder, { enabled: false, hour: 21, endpoint: null, always: false });
    const d = richData();
    d.version = 10;
    d.settings.reminder = { enabled: "sì", hour: 99, endpoint: 7, always: "sì" };
    assert.deepEqual(migrate(d, NOW).data.settings.reminder, { enabled: false, hour: 21, endpoint: null, always: false });
    d.settings.reminder = { enabled: true, hour: 20, endpoint: "https://web.push.apple.com/x", always: true };
    assert.deepEqual(migrate(d, NOW).data.settings.reminder, { enabled: true, hour: 20, endpoint: "https://web.push.apple.com/x", always: true });
  });
});
