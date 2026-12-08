import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("ogni foglio di index.html è registrato in initSheets, così si chiude con la X, il trascinamento e il tocco fuori", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const ids = [...html.matchAll(/<section id="([^"]+)" class="sheet\b/g)].map((m) => m[1]);
  const call = app.match(/initSheets\(\[([^\]]*)\]\)/)[1];
  assert.ok(ids.length > 5);
  for (const id of ids) assert.ok(call.includes(`#${id}"`), `${id} manca da initSheets`);
});
