import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { readPdfText } from "../src/text";

/* Issue #235: the text reader the portal's CV prefill uses. */
async function pdf(rows: string[][]) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842]);
  rows.forEach((row, index) => row.forEach((text, at) => page.drawText(text, { x: 50 + at * 200, y: 800 - index * 18, size: 11, font })));
  return doc.save();
}

test("rows come top to bottom with their columns apart", async () => {
  const read = await readPdfText(await pdf([["Date of birth", "14/03/2005"], ["Nationality", "Brazilian, Portuguese"]]));
  assert.deepEqual(read, { ok: true, rows: [["Date of birth", "14/03/2005"], ["Nationality", "Brazilian, Portuguese"]] });
});

test("no usable text, a page with no text and bytes that are not a PDF are refused", async () => {
  assert.deepEqual(await readPdfText(await pdf([["CV"]])), { ok: false, reason: "no_text_layer" });
  assert.deepEqual(await readPdfText(await pdf([])), { ok: false, reason: "no_text_layer" });
  assert.deepEqual(await readPdfText(new TextEncoder().encode("hello")), { ok: false, reason: "invalid_pdf" });
});
