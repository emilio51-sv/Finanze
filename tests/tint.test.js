import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migrate } from "../js/data/migrate.js";
import { createInitialData, TINTS } from "../js/data/schema.js";

const NOW = new Date(2026, 10, 29, 10, 0);
const css = readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const theme = readFileSync(new URL("../js/ui/theme.js", import.meta.url), "utf8");

describe("tinta dell'app (v15)", () => {
  test("i dati di prima restano rossi", () => {
    const old = createInitialData(); old.version = 14; Reflect.deleteProperty(old.settings, "tint");
    assert.equal(migrate(old, NOW).data.settings.tint, "rosso");
  });

  test("una tinta scelta resta, una sconosciuta torna rossa", () => {
    const d = createInitialData();
    d.settings.tint = "rosa";
    assert.equal(migrate(d, NOW).data.settings.tint, "rosa");
    d.settings.tint = "arcobaleno";
    assert.equal(migrate(d, NOW).data.settings.tint, "rosso");
  });

  test("ogni tinta oltre al rosso ha i colori in app.css per i due temi", () => {
    for (const t of TINTS.filter((x) => x !== "rosso")) {
      assert.ok(css.includes(`:root[data-tint="${t}"]:not([data-theme="dark"])`), `${t} chiaro`);
      assert.ok(css.includes(`:root[data-tint="${t}"][data-theme="dark"]`), `${t} scuro`);
    }
  });

  test("il menu, i colori del mercurio e i nomi hanno tutte e sole le tinte", () => {
    const radios = [...html.matchAll(/name="cfg-tint" value="([a-z]+)"/g)].map((m) => m[1]);
    assert.deepEqual(radios, TINTS);
    for (const t of TINTS) {
      assert.match(theme, new RegExp(`\\n  ${t}: \\{ light: "#`), `${t} in TINT_COLORS`);
      assert.match(theme, new RegExp(`\\n  ${t}: "`), `${t} in TINT_NAMES`);
    }
  });
});
