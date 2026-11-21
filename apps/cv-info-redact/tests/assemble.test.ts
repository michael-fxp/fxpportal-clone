import assert from "node:assert/strict";
import test from "node:test";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFStream, decodePDFRawStream } from "pdf-lib";
import { REDACTOR_VERSION } from "../src/contract";
import { FAKE } from "./fake-player";
import { callAssemble, fixture, redacted, renderJpegs } from "./helpers";

const latin1 = (b: Uint8Array) => new TextDecoder("latin1").decode(b);

/** Every object of the PDF; streams inflated except image data (DCT), which is pixels. Returns the text to search and the parsed doc. */
async function walk(pdf: Uint8Array) {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  let all = "";
  const kinds: string[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFStream) {
      const d = obj.dict;
      const sub = d.get(PDFName.of("Subtype"))?.toString();
      kinds.push(sub ?? d.get(PDFName.of("Type"))?.toString() ?? "stream");
      all += d.toString();
      if (sub !== "/Image" && obj instanceof PDFRawStream) all += latin1(decodePDFRawStream(obj).decode());
    } else {
      if (obj instanceof PDFDict) kinds.push(obj.get(PDFName.of("Type"))?.toString() ?? "dict");
      all += obj.toString();
    }
  }
  return { doc, all, kinds };
}

test("6. /assemble: one page per image at the given size, one image XObject per page, no text, fonts, Info, XMP or annotations", async () => {
  const { pages, sizes } = await renderJpegs(await redacted("cv-form.pdf"));
  sizes.push([841.89, 1190.55]); pages.push(pages[0]);
  const res = await callAssemble(pages, sizes);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Redactor-Version"), String(REDACTOR_VERSION));
  const { doc, all, kinds } = await walk(new Uint8Array(await res.arrayBuffer()));
  assert.equal(doc.getPageCount(), 2);
  doc.getPages().forEach((p, i) => {
    const { width, height } = p.getSize();
    assert.ok(Math.abs(width - sizes[i][0]) < 0.01 && Math.abs(height - sizes[i][1]) < 0.01);
    const xo = p.node.Resources()?.lookup(PDFName.of("XObject"), PDFDict);
    assert.equal(xo?.keys().length, 1, "one image per page");
    assert.equal(p.node.Resources()?.has(PDFName.of("Font")), false);
    assert.equal(p.node.has(PDFName.of("Annots")), false);
  });
  assert.equal(doc.context.trailerInfo.Info, undefined, "no Info");
  assert.equal(doc.catalog.has(PDFName.of("Metadata")), false, "no XMP");
  assert.doesNotMatch(all, /\bBT\b|\bTj\b|\bTJ\b|\/Font|\/Annots|\/Metadata|\/Info/);
  assert.deepEqual([...new Set(kinds)].sort(), ["/Catalog", "/Image", "/Page", "/Pages", "stream"].sort());
  void PDFArray;
});

test("7. end to end with hidden data: the partner copy holds none of the email, phones or handle (metadata, under a rectangle, render mode 3, font name, EXIF, off-page)", async () => {
  const source = await fixture("hidden.pdf");
  assert.match(latin1(source), /jordan\.example@example\.com/, "the fixture holds it in plain bytes");
  const { pages, sizes } = await renderJpegs(await redacted("hidden.pdf"));
  const res = await callAssemble(pages, sizes);
  assert.equal(res.status, 200);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const { all } = await walk(bytes);
  const whole = all + latin1(bytes);
  for (const s of [FAKE.email, "jordan.example", "Jordan.Example", FAKE.phoneDisplay, "9171234567", FAKE.whatsapp, FAKE.instagram, "-at-example"]) assert.ok(!whole.includes(s), s);
});

test("8. /assemble refuses a non-JPEG part, and rebuilds a JPEG from pixels only (no EXIF, XMP, COM, extra segment or bytes after EOI)", async () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const bad = await callAssemble([png], [[595, 842]], ["image/png"]);
  assert.equal(bad.status, 422); assert.deepEqual(await bad.json(), { error: "invalid_pages" });
  assert.equal((await callAssemble([await fixture("secrets.jpg")], [[595, 842], [1, 1]])).status, 422, "sizes must match the page count");
  assert.equal((await callAssemble([], [])).status, 422);
  const secrets = await fixture("secrets.jpg");
  assert.ok(latin1(secrets).includes(FAKE.email));
  const res = await callAssemble([secrets], [[595, 842]]);
  assert.equal(res.status, 200);
  const out = new Uint8Array(await res.arrayBuffer());
  assert.ok(!latin1(out).includes(FAKE.email) && !latin1(out).includes("Exif") && !latin1(out).includes("Photoshop") && !latin1(out).includes("xmpmeta"));
  assert.ok(!latin1(out).includes(latin1(secrets.subarray(secrets.length - 400, secrets.length - 40))), "the image bytes are new");
});

test("/assemble refuses an image larger than 2400 x 3400", async () => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const c = createCanvas(2401, 100); c.getContext("2d").fillRect(0, 0, 10, 10);
  const res = await callAssemble([new Uint8Array(c.encodeSync("jpeg", 50))], [[595, 842]]);
  assert.equal(res.status, 422);
});
