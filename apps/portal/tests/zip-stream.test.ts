import assert from "node:assert/strict";
import test from "node:test";
import { crc32 as nodeCrc32 } from "node:zlib";
import { crc32, zipLength, zipName, zipStream, zipText } from "../src/server/zip-stream";
import type { ZipEntry } from "../src/server/zip-stream";
import { readZip } from "./zip-read";

/*
 * Issue #697: the store-only ZIP stream behind Download all. An independent reader (zip-read.ts) walks the archive the way an unzip tool does: end record, central directory, local header, data,
 * data descriptor; ZIP64 included. Nothing here reads the writer's own helpers except the ones under test.
 */

const bytesOf = (text: string) => new TextEncoder().encode(text);
const entryOf = (name: string, data: Uint8Array, pieces = 1): ZipEntry => ({
  name, size: data.byteLength,
  open: async () => new ReadableStream<Uint8Array>({
    start(controller) {
      const step = Math.max(1, Math.ceil(data.byteLength / pieces));
      for (let at = 0; at < data.byteLength; at += step) controller.enqueue(data.slice(at, at + step));
      controller.close();
    },
  }),
});
async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); }
  const out = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.byteLength; }
  return out;
}

test("crc32 matches zlib for empty, short, 8-byte multiples and long data, and continues across chunks", () => {
  const long = new Uint8Array(100_003).map((_, index) => (index * 31 + (index >> 7)) & 255);
  for (const size of [0, 1, 7, 8, 9, 15, 16, 17, 1000, long.length]) {
    const data = long.subarray(0, size);
    assert.equal(crc32(0, data), nodeCrc32(data), `${size} bytes`);
  }
  let crc = 0;
  for (let at = 0; at < long.length; at += 4099) crc = crc32(crc, long.subarray(at, at + 4099));
  assert.equal(crc, nodeCrc32(long), "chunked in 4099-byte pieces");
});

test("an archive of stored entries opens with a standard reader: names (UTF-8), data, CRCs, and an empty file", async () => {
  const photo = new Uint8Array(70_000).map((_, index) => (index * 7) & 255);
  const entries = [entryOf("Photo 1.jpg", photo, 5), entryOf("Zoë – clip ünï.mp4", bytesOf("clip bytes"), 3), entryOf("empty.txt", new Uint8Array(0)), zipText("links.txt", "Links\n")];
  const bytes = await collect(zipStream(entries, { modified: new Date(2026, 10, 9, 18, 30, 12) }));
  const { entries: read, wideEnd } = readZip(bytes);
  assert.equal(wideEnd, false);
  assert.deepEqual(read.map(item => item.name), ["Photo 1.jpg", "Zoë – clip ünï.mp4", "empty.txt", "links.txt"], "the order given, UTF-8 names");
  assert.deepEqual(read.map(item => Buffer.from(item.data).toString("hex")), [Buffer.from(photo).toString("hex"), Buffer.from("clip bytes").toString("hex"), "", Buffer.from("Links\n").toString("hex")]);
  for (const item of read) {
    assert.equal(item.crc, nodeCrc32(item.data), `${item.name}: the CRC is of the data`);
    assert.equal(item.method, 0, "no compression");
    assert.equal(item.flags & 0x0808, 0x0808, "descriptor and UTF-8 flags");
    assert.equal(item.wide, false);
  }
  assert.equal(bytes.byteLength, zipLength(entries), "zipLength is the exact byte count, so the response can state its Content-Length");
});

test("an empty archive is just the end record", async () => {
  const bytes = await collect(zipStream([]));
  assert.equal(bytes.byteLength, 22);
  assert.equal(zipLength([]), 22);
  assert.deepEqual(readZip(bytes).entries, []);
});

test("ZIP64: entries and offsets past the limit get 8-byte sizes, the end gets the ZIP64 records, and zipLength still equals the bytes", async () => {
  // The limit stands in for 4 GiB so the layout can be checked with small data.
  const limit = 64;
  const small = bytesOf("tiny"), big = new Uint8Array(100).map((_, index) => index), later = bytesOf("after the offset limit");
  const entries = [entryOf("a.txt", small), entryOf("big.bin", big, 4), entryOf("later.txt", later)];
  const bytes = await collect(zipStream(entries, { limit }));
  const { entries: read, wideEnd } = readZip(bytes);
  assert.equal(wideEnd, true, "the directory sits past the limit");
  assert.deepEqual(read.map(item => [item.name, item.wide]), [["a.txt", false], ["big.bin", true], ["later.txt", false]], "only the big entry is wide");
  assert.deepEqual(read.map(item => Buffer.from(item.data).toString("hex")), [small, big, later].map(data => Buffer.from(data).toString("hex")));
  for (const item of read) assert.equal(item.crc, nodeCrc32(item.data));
  assert.equal(bytes.byteLength, zipLength(entries, { limit }));
});

test("the entry count that overflows 16 bits asks for the ZIP64 end records", async () => {
  const entries = Array.from({ length: 0xffff }, (_, index) => zipText(`f${index}`, ""));
  assert.equal(zipLength(entries), zipLength(entries, { limit: 0xffffffff }));
  const bytes = await collect(zipStream(entries));
  const { entries: read, wideEnd } = readZip(bytes);
  assert.equal(wideEnd, true);
  assert.equal(read.length, 0xffff);
  assert.equal(bytes.byteLength, zipLength(entries));
});

test("the entries open one at a time, only when their turn comes, so a big file is never held with the next", async () => {
  const log: string[] = [];
  const entries: ZipEntry[] = ["one", "two", "three"].map(name => ({
    name, size: 4,
    open: async () => { log.push(`open ${name}`); return new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytesOf(name.slice(0, 4).padEnd(4, "-"))); controller.close(); log.push(`read ${name}`); } }); },
  }));
  const reader = zipStream(entries).getReader();
  assert.deepEqual(log, [], "nothing opens before the first pull");
  await reader.read(); // the first local header
  await reader.read(); // the first entry's data
  assert.deepEqual(log, ["open one", "read one"]);
  for (;;) { const { done } = await reader.read(); if (done) break; }
  assert.deepEqual(log, ["open one", "read one", "open two", "read two", "open three", "read three"]);
});

test("an entry that grew or shrank since the ZIP was planned breaks the stream instead of writing a wrong archive", async () => {
  const lie = (claimed: number, actual: string): ZipEntry => ({ name: "x", size: claimed, open: async () => new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytesOf(actual)); controller.close(); } }) });
  await assert.rejects(collect(zipStream([lie(3, "abcdef")])), /longer than when the ZIP was planned/);
  await assert.rejects(collect(zipStream([lie(9, "abc")])), /shorter than when the ZIP was planned/);
  let broken = 0;
  await assert.rejects(collect(zipStream([lie(9, "abc")], { onBroken: () => broken++ })));
  await collect(zipStream([lie(3, "abc")], { onBroken: () => broken++ }));
  assert.equal(broken, 1, "a broken archive is reported once, a whole one never (issue #759)");
});

test("cancelling the download cancels the file being read", async () => {
  let cancelled = false;
  const stuck: ZipEntry = { name: "big", size: 10, open: async () => new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(bytesOf("ab")); }, cancel() { cancelled = true; } }) };
  const reader = zipStream([stuck]).getReader();
  await reader.read(); await reader.read();
  await reader.cancel();
  assert.equal(cancelled, true, "the R2 body is released");
});

test("zipName: a name with no folders or forbidden characters, at most 150 characters, a repeat kept as (2), (3) before the extension, compared without case", () => {
  const taken = new Set<string>();
  assert.equal(zipName("Photo 1.jpg", taken), "Photo 1.jpg");
  assert.equal(zipName("photo 1.JPG", taken), "photo 1 (2).JPG", "the same name in other case is a repeat");
  assert.equal(zipName("Photo 1.jpg", taken), "Photo 1 (3).jpg");
  assert.equal(zipName("../../etc/passwd", taken), "passwd", "no folders");
  assert.equal(zipName("C:\\Users\\pia\\clip.mp4", taken), "clip.mp4", "no Windows folders");
  assert.equal(zipName('a:b*c?"d<e>f|g.mp4', taken), "a b c d e f g.mp4", "forbidden characters become a space");
  assert.equal(zipName("   ", taken), "file", "nothing left: a default");
  assert.equal(zipName(".hidden", taken), "hidden", "no leading dot");
  assert.equal(zipName("noext", taken), "noext");
  assert.equal(zipName("noext", taken), "noext (2)");
  const long = zipName(`${"x".repeat(300)}.mp4`, new Set());
  assert.equal(long.length, 150);
  assert.ok(long.endsWith(".mp4"), "the extension survives the cut");
  assert.equal(zipName("tab\tname\u0000.txt", new Set()), "tab name .txt", "control characters are stripped");
});
