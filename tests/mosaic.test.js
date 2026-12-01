/** Mosaico: il testo sopra i blocchi delle categorie resta leggibile (almeno 4,5:1). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { inkOn, blockColors, CAT_COLORS } from "../js/ui/icons.js";

const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("inkOn sceglie il testo con più contrasto", () => {
  assert.equal(inkOn("#000000"), "#FFFFFF");
  assert.equal(inkOn("#FFFFFF"), "#0A0A0C");
  assert.equal(inkOn("#F59E0B"), "#0A0A0C");
});

test("ogni colore di categoria ha testo ad almeno 4,5:1", () => {
  for (const [key, col] of Object.entries(CAT_COLORS)) {
    const { bg, ink } = blockColors(col);
    assert.ok(ratio(bg, ink) >= 4.5, `${key} ${bg}: ${ratio(bg, ink).toFixed(2)}`);
  }
});
