/** Foto profilo: può arrivare da un backup, quindi non deve mai diventare HTML. */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

const ATTR = 'x" onerror="void 0';

describe("foto profilo", () => {
  test("a schermo è solo l'indirizzo di un <img>, mai HTML", async (t) => {
    const saved = { document: globalThis.document, window: globalThis.window };
    t.after(() => Object.assign(globalThis, saved));
    const fakeEl = () => ({
      children: [], attrs: {}, textContent: "",
      setAttribute(k, v) { this.attrs[k] = v; },
      replaceChildren(...c) { this.children = c; },
      set innerHTML(v) { assert.fail("innerHTML non va usato per la foto"); }
    });
    const els = { "#btn-avatar": fakeEl(), "#menu-avatar": fakeEl(), "#header-avatar": fakeEl() };
    globalThis.document = { querySelector: (s) => els[s] ?? null, createElement: (tag) => ({ tag }) };
    globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }) };
    const { ctx } = await import("../js/ui/context.js");
    const { renderProfilePhoto } = await import("../js/ui/menu.js");

    ctx.store = { data: { settings: { profilePhoto: ATTR } } };
    renderProfilePhoto();
    for (const id of ["#menu-avatar", "#header-avatar"]) assert.deepEqual(els[id].children, [{ tag: "img", src: ATTR, alt: "" }]);

    /* senza foto resta vuoto: la sagoma la disegna il CSS */
    ctx.store.data.settings.profilePhoto = null;
    renderProfilePhoto();
    assert.equal(els["#menu-avatar"].textContent, "");
    assert.equal(els["#header-avatar"].textContent, "");
  });
});
