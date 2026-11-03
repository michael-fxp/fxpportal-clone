import assert from "node:assert/strict";
import test from "node:test";
import { MAX_RECEIPT_BYTES, MAX_UPLOAD_BYTES, RECEIPT_ACCEPT, RECEIPT_HELP, checkReceipt, checkReceiptFile, checkReceiptMeta, cleanFileName, formatBytes, sniffReceipt } from "../src/lib/receipt";
import { SIGNATURES, receiptFile } from "./onboarding-fixtures";

/* The payment receipt file rules (plan 0063): one helper, used by the player's page in the browser and on the server. */

test("receipt rules: 10 MB, PDF PNG JPEG WebP, name and declared type must agree", () => {
  assert.equal(MAX_RECEIPT_BYTES, 10 * 1024 * 1024);
  assert.ok(MAX_UPLOAD_BYTES > MAX_RECEIPT_BYTES && MAX_UPLOAD_BYTES - MAX_RECEIPT_BYTES <= 128 * 1024, "upload cap = receipt cap + small overhead");
  assert.equal(RECEIPT_ACCEPT, "application/pdf,image/png,image/jpeg,image/webp");
  assert.equal(RECEIPT_HELP, "Sending a receipt starts a review. The payment still needs to be confirmed.");
  const ok = (name: string, type: string, size = 100) => checkReceiptMeta({ name, type, size });
  assert.deepEqual(ok("a.pdf", "application/pdf"), { ok: true, kind: "pdf" });
  assert.deepEqual(ok("A.PNG", "IMAGE/PNG"), { ok: true, kind: "png" }, "case does not matter");
  assert.deepEqual(ok("a.jpg", "image/jpeg"), { ok: true, kind: "jpeg" });
  assert.deepEqual(ok("a.jpeg", "image/jpeg"), { ok: true, kind: "jpeg" });
  assert.deepEqual(ok("a.webp", "image/webp"), { ok: true, kind: "webp" });
  assert.deepEqual(ok("a.png", "image/png", MAX_RECEIPT_BYTES), { ok: true, kind: "png" });
  assert.deepEqual(ok("a.png", "image/png", MAX_RECEIPT_BYTES + 1), { ok: false, status: 413, message: "Choose a file up to 10 MB." });
  assert.equal(ok("a.png", "image/png", 0).ok, false);
  for (const [name, type] of [["a.gif", "image/gif"], ["a.svg", "image/svg+xml"], ["a.docx", "application/msword"], ["a.png", "image/jpeg"], ["a.pdf", "image/png"], ["a.png", ""], ["png", "image/png"], ["a.png.exe", "image/png"], ["a.jfif", "image/jpeg"]]) {
    const result = ok(name, type);
    assert.ok(!result.ok && result.status === 415, `${name} ${type}`);
  }
});

test("receipt signatures: the first bytes must show the type the name and declared type claim", () => {
  const head = (bytes: readonly number[]) => Uint8Array.from([...bytes, 0, 0, 0, 0]);
  assert.equal(sniffReceipt(head(SIGNATURES.pdf)), "pdf");
  assert.equal(sniffReceipt(head(SIGNATURES.png)), "png");
  assert.equal(sniffReceipt(head(SIGNATURES.jpeg)), "jpeg");
  assert.equal(sniffReceipt(head(SIGNATURES.webp)), "webp");
  assert.equal(sniffReceipt(head([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x41, 0x56, 0x45])), undefined, "RIFF WAVE is not WebP");
  assert.equal(sniffReceipt(head([0x47, 0x49, 0x46, 0x38])), undefined, "GIF");
  assert.equal(sniffReceipt(new Uint8Array()), undefined);
  assert.equal(sniffReceipt(head([0x25, 0x50, 0x44])), undefined, "a truncated signature");
  const file = { name: "slip.png", type: "image/png", size: 100 };
  assert.deepEqual(checkReceipt(file, head(SIGNATURES.png)), { ok: true, kind: "png" });
  const mismatch = checkReceipt(file, head(SIGNATURES.pdf));
  assert.ok(!mismatch.ok && mismatch.status === 415 && /content does not match/.test(mismatch.message));
  assert.ok(!checkReceipt({ ...file, size: MAX_RECEIPT_BYTES + 1 }, head(SIGNATURES.png)).ok);
});

test("stored file names are cleaned and sizes are shown in KB or MB", () => {
  assert.equal(cleanFileName("C:\\Users\\jane\\slip.png"), "slip.png");
  assert.equal(cleanFileName("../../etc/passwd.png"), "passwd.png");
  assert.equal(cleanFileName("a\u0000b\nc.png"), "abc.png");
  assert.equal(cleanFileName(""), "receipt");
  assert.equal(cleanFileName("x".repeat(300) + ".png").length, 120);
  assert.equal(formatBytes(100), "1 KB");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(1.5 * 1024 * 1024), "1.5 MB");
});

test("checkReceiptFile reads a real file: it accepts each type with matching first bytes and refuses a renamed file, an empty one, a big one and an unknown type, the way the page and the server both do", async () => {
  for (const [kind, name, type] of [["pdf", "a.pdf", "application/pdf"], ["png", "a.png", "image/png"], ["jpeg", "a.jpg", "image/jpeg"], ["webp", "a.webp", "image/webp"]] as const) {
    assert.deepEqual(await checkReceiptFile(receiptFile({ name, type, head: SIGNATURES[kind] })), { ok: true, kind }, kind);
  }
  const renamed = await checkReceiptFile(receiptFile({ name: "slip.png", type: "image/png", head: SIGNATURES.pdf }));
  assert.ok(!renamed.ok && renamed.status === 415 && /content does not match/.test(renamed.message), "a PDF renamed to .png is caught by its first bytes");
  const text = await checkReceiptFile(new File(["hello, not an image"], "slip.png", { type: "image/png" }));
  assert.ok(!text.ok && text.status === 415);
  const empty = await checkReceiptFile(new File([], "slip.png", { type: "image/png" }));
  assert.ok(!empty.ok && empty.status === 400);
  const big = await checkReceiptFile(receiptFile({ size: MAX_RECEIPT_BYTES + 1 }));
  assert.ok(!big.ok && big.status === 413 && big.message === "Choose a file up to 10 MB.");
  const type = await checkReceiptFile(receiptFile({ name: "a.gif", type: "image/gif" }));
  assert.ok(!type.ok && type.status === 415);
  const unreadable = await checkReceiptFile({ name: "a.png", type: "image/png", size: 10, slice: () => ({ arrayBuffer: () => Promise.reject(new Error("gone")) }) });
  assert.ok(!unreadable.ok, "a file that cannot be read is refused, not accepted");
});
