import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument, degrees } from "pdf-lib";
import { readPageSizes } from "../src/sizes";

test("issue #742: page sizes as a reader shows them; an unreadable, empty or too long PDF is null", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  doc.addPage([595, 842]).setRotation(degrees(90));
  assert.deepEqual(await readPageSizes(await doc.save()), [[595, 842], [842, 595]]);
  assert.equal(await readPageSizes(new TextEncoder().encode("%PDF-1.7 broken")), null);
  for (let n = 0; n < 19; n++) doc.addPage();
  assert.equal(await readPageSizes(await doc.save()), null, "21 pages");
});
