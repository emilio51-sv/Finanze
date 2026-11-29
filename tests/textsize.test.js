import { test } from "node:test";
import assert from "node:assert/strict";
import { textScale, MAX_TEXT_SCALE } from "../js/ui/textsize.js";

test("scala del testo dalla dimensione di sistema, mai sotto 1 né sopra il massimo", () => {
  assert.equal(textScale(17), 1);
  assert.equal(textScale(14), 1);
  assert.equal(textScale(19), 1.12);
  assert.equal(textScale(21), 1.24);
  assert.equal(textScale(40), MAX_TEXT_SCALE);
  assert.equal(textScale(NaN), 1);
  assert.equal(textScale(0), 1);
});
