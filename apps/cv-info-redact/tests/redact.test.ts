import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { REDACTOR_VERSION } from "../src/contract";
import worker from "../src/index";
import { FAKE, VALUES } from "./fake-player";
import { callRedact, fixture, items, redacted, squashed, text } from "./helpers";

const SECRETS = [FAKE.email, "9171234567", "9187654321", "samplestreet", FAKE.instagram, "riley.coach@", "3334444"];
const absent = async (pdf: Uint8Array, label: string) => {
  const t = (await squashed(pdf)).replace(/[-()+.]/g, m => (m === "." || m === "-" ? m : ""));
  const digitsOnly = (await text(pdf)).replace(/[^\d\n]/g, "");
  for (const s of SECRETS) {
    if (/^\d+$/.test(s)) assert.ok(!digitsOnly.split("\n").some(l => l.includes(s)), `${label}: ${s} still in the text`);
    else assert.ok(!t.includes(s.toLowerCase().replace(/\s+/g, "")), `${label}: ${s} still in the text`);
  }
};

/** The boxes appended at the end of the page content: [x, y, w, h]. */
async function boxes(pdf: Uint8Array, page = 0): Promise<number[][]> {
  const doc = await PDFDocument.load(pdf);
  const c = doc.context.lookup(doc.getPage(page).node.get(PDFName.of("Contents")));
  const bytes = c instanceof PDFRawStream ? decodePDFRawStream(c).decode() : new Uint8Array();
  const s = new TextDecoder("latin1").decode(bytes);
  const tail = s.slice(s.lastIndexOf("q 0 0 0 rg"));
  return [...tail.matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re/g)].map(m => m.slice(1, 5).map(Number));
}
const covers = (bs: number[][], x: number, y: number) => bs.some(([bx, by, w, h]) => x >= bx && x <= bx + w && y >= by && y <= by + h);

for (const name of ["cv-form.pdf", "canva.pdf", "word.pdf"]) {
  test(`1. ${name}: the fake player's email, phone, WhatsApp, address, Instagram handle and the reference's contacts are gone from the text`, async () => {
    const before = await text(await fixture(name));
    assert.match(before.replace(/\s+/g, ""), /jordan\.example@example\.com/, "the fixture holds the email");
    const out = await redacted(name);
    await absent(out, name);
    assert.match(await text(out), /Jordan Example/, "the name stays");
  });
}

test("1. an email split across two /Contents parts, and across the page stream and a Form XObject, is removed", async () => {
  const out = await redacted("split-contents.pdf");
  const t = await squashed(out);
  assert.ok(!t.includes("jordan.example"), t);
  assert.ok(!t.includes("example.com"), t);
  assert.ok(!t.includes("riley.coach"), t);
  assert.match(t, /keptline2019-2020/);
});

test("2. text after a removed operation keeps its position (Tj, TJ, ' and \"), and boxes cover the removed text", async () => {
  const [before] = await items(await fixture("word.pdf"));
  const out = await redacted("word.pdf");
  const [after] = await items(out);
  for (const tail of [" | Club: FC Sample", " (after)", " WhatsApp", " since 2015"]) {
    // pdf.js joins a line into one item before the redaction; the tail ends that item, so its start is the item's end minus the tail's own width.
    const a = before.find(i => i.str.endsWith(tail.trim())), b = after.find(i => i.str.trim() === tail.trim());
    assert.ok(a && b, `${tail} is in both`);
    const expected = a.x + a.width - b.width;
    assert.ok(Math.abs(expected - b.x) <= 0.5 && Math.abs(a.y - b.y) <= 0.5, `${tail}: ${expected},${a.y} -> ${b.x},${b.y}`);
  }
  const bs = await boxes(out);
  const email = before.find(i => i.str.includes("jordan.example"))!;
  assert.ok(covers(bs, email.x + email.width * 0.4, email.y + 3), "a box covers where the email was (the middle of that line)");
  assert.ok(!covers(bs, email.x + 2, email.y + 3), "the label before it stays visible");
});

test("3. dates, seasons and stats stay; a TJ with a year and an email goes whole; the date after a Contact line stays", async () => {
  const out = await redacted("dates.pdf");
  const t = await text(out);
  for (const keep of ["12/03/2005", "2005-03-12", "12.03.2005", "2019-2020", "2020/2021", "2468013 minutes", "Contact"]) assert.ok(t.includes(keep), `${keep} stays`);
  assert.equal(t.match(/2005-03-12/g)?.length, 2, "both 2005-03-12 lines stay, also the one right after Contact");
  assert.ok(!t.includes("john@x.com") && !t.includes("Born 2005"), "the shared TJ is removed whole");
});

test("4. a labelled number not in D1 and a local-format phone matching an international D1 value are removed; an address-only contact copy is removed", async () => {
  const t = await text(await redacted("dates.pdf"));
  assert.ok(!t.includes("0917 555 0101"), "Phone: label");
  assert.ok(!t.includes("0917 123 4567"), "0917 123 4567 vs +639171234567");
  const onlyAddress = await squashed(await redacted("cv-form.pdf", [{ kind: "address", value: FAKE.address }]));
  assert.ok(!onlyAddress.includes("samplestreet"), onlyAddress);
});

test("5. unreadable text, scans, size 0 with Tc and render mode 7 are refused with the right code; boxes land after an unbalanced cm; every answer has X-Redactor-Version", async () => {
  for (const [name, status, code] of [["no-tounicode.pdf", 422, "no_text_layer"], ["no-text.pdf", 422, "no_text_layer"], ["size-zero.pdf", 422, "unsupported_pdf"], ["render-mode-7.pdf", 422, "unsupported_pdf"]] as const) {
    const res = await callRedact(await fixture(name));
    assert.equal(res.status, status, name);
    assert.deepEqual(await res.json(), { error: code }, name);
    assert.equal(res.headers.get("X-Redactor-Version"), String(REDACTOR_VERSION));
  }
  const out = await redacted("unbalanced-cm.pdf");
  const bs = await boxes(out);
  assert.ok(covers(bs, 120, 762), `box in default page coordinates: ${JSON.stringify(bs)}`);
  assert.ok(!(await squashed(out)).includes("jordan.example"));
  const ok = await callRedact(await fixture("cv-form.pdf"));
  assert.equal(ok.headers.get("X-Redactor-Version"), String(REDACTOR_VERSION));
  assert.ok(Number(ok.headers.get("X-Redact-Count")) >= 6);
  assert.deepEqual(JSON.parse(ok.headers.get("X-Page-Sizes")!), [[595.28, 841.89]]);
  for (const req of [new Request("https://x/redact"), new Request("https://x/other", { method: "POST" })]) {
    const res = await worker.fetch(req);
    assert.equal(res.status, 404); assert.equal(res.headers.get("X-Redactor-Version"), String(REDACTOR_VERSION));
  }
  const bad = new FormData(); bad.set("file", new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.pdf")); bad.set("values", "[]");
  const big = await worker.fetch(new Request("https://x/redact", { method: "POST", body: bad }));
  assert.equal(big.status, 413); assert.deepEqual(await big.json(), { error: "too_large" });
  const junk = await callRedact(new TextEncoder().encode("not a pdf"));
  assert.equal(junk.status, 422); assert.deepEqual(await junk.json(), { error: "invalid_pdf" });
});

test("more than 20 pages is too_large; A3 keeps its size", async () => {
  const doc = await PDFDocument.create();
  for (let k = 0; k < 21; k++) doc.addPage();
  const res = await callRedact(await doc.save());
  assert.equal(res.status, 413); assert.deepEqual(await res.json(), { error: "too_large" });
  const a3 = await callRedact(await fixture("a3.pdf"));
  assert.equal(a3.status, 200);
  assert.deepEqual(JSON.parse(a3.headers.get("X-Page-Sizes")!), [[841.89, 1190.55]]);
});

test("hidden text (under a rectangle, render mode 3, off the page) is removed from the redacted copy too", async () => {
  const t = await squashed(await redacted("hidden.pdf"));
  assert.ok(!t.includes("jordan.example") && !t.includes("9171234567") && !t.includes("9187654321"), t);
  assert.match(t, /plainwords/);
});

test("values are validated", async () => {
  const body = new FormData(); body.set("file", new File([await fixture("cv-form.pdf")], "cv.pdf")); body.set("values", JSON.stringify([{ kind: "name", value: "x" }]));
  const res = await worker.fetch(new Request("https://x/redact", { method: "POST", body }));
  assert.equal(res.status, 400);
  void VALUES;
});
