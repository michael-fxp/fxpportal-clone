import assert from "node:assert/strict";
import test from "node:test";
import { PLAN_HEADER, PLAN_TYPE, mediaZipGate } from "../src/server/media-zip-gate";
import type { PlanFiles, PlannedEntry } from "../src/server/media-zip-gate";
import { readZip } from "./zip-read";

/* Issue #820: the Worker entry writes the archive of Download all itself, at the browser's speed. worker.ts is not bundled here; the gate is what it calls. */
const URL_OF = "https://portal.test/api/videos/v1/media.zip?ticket=abcdefgh", CHUNK = 64 * 1024;
const get = (url = URL_OF, init: RequestInit = {}) => new Request(url, { headers: { cookie: "session=1" }, ...init });
/** A bucket whose files are made as they are read, and that counts the bytes handed out. */
function bucket(size: number) {
  const read = { bytes: 0, opened: 0 };
  const files = { get: async (_key: string, options: { onlyIf: { etagMatches: string } }) => {
    if (options.onlyIf.etagMatches !== "e1") return { key: _key };
    read.opened++;
    let left = size;
    return { body: new ReadableStream<Uint8Array>({ pull(controller) { if (!left) return controller.close(); const part = new Uint8Array(Math.min(left, CHUNK)); left -= part.length; read.bytes += part.length; controller.enqueue(part); } }, { highWaterMark: 0 }) };
  } } as unknown as PlanFiles;
  return { files, read };
}
const planned = (plan: PlannedEntry[]) => async (request: Request) => {
  assert.equal(request.headers.get(PLAN_HEADER), "1", "the route is asked for the plan");
  assert.equal(request.headers.get("cookie"), "session=1", "the session goes with it");
  return new Response(JSON.stringify(plan), { headers: { "content-type": PLAN_TYPE, "cache-control": "private, no-store", "content-disposition": "attachment; filename=\"Pia_media.zip\"", "set-cookie": "started=1; Path=/" } });
};
const clips = (count: number, size: number): PlannedEntry[] => Array.from({ length: count }, (_, i) => ({ name: `clip-${i + 1}.mp4`, size, key: `k${i + 1}`, etag: "e1" }));

test("the gate answers the archive with its exact length and the route's own headers, never the plan", async () => {
  const { files } = bucket(100_000), answer = (await mediaZipGate(get(), files, planned([...clips(3, 100_000), { name: "links.txt", text: "Clip 4" }])))!;
  const bytes = new Uint8Array(await answer.arrayBuffer());
  assert.deepEqual([answer.headers.get("content-type"), answer.headers.get("content-length"), answer.headers.get("cache-control"), answer.headers.get("set-cookie")], ["application/zip", String(bytes.length), "private, no-store", "started=1; Path=/"]);
  assert.deepEqual(readZip(bytes).entries.map(entry => entry.name), ["clip-1.mp4", "clip-2.mp4", "clip-3.mp4", "links.txt"]);
});

test("80 clips of 100 MB are read at the browser's speed: a browser that has read 1 MB has not pulled the next clips", async () => {
  const size = 100 * 1024 * 1024, { files, read } = bucket(size), reader = (await mediaZipGate(get(), files, planned(clips(80, size))))!.body!.getReader();
  for (let got = 0; got < 1024 * 1024;) got += (await reader.read()).value!.length;
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(read.opened, 1);
  assert.ok(read.bytes <= 1024 * 1024 + 4 * CHUNK, `${read.bytes} bytes were read ahead`);
  await reader.cancel();
});

test("a refusal goes back as it is, a changed file breaks the download, and other requests are left to Next.js", async () => {
  const { files } = bucket(10), refused = Response.json({ error: "Video not found." }, { status: 404 });
  assert.equal(await mediaZipGate(get(), files, async () => refused), refused);
  const changed = (await mediaZipGate(get(), files, planned([{ name: "a.mp4", size: 10, key: "k", etag: "old" }])))!;
  await assert.rejects(changed.arrayBuffer());
  const never = async () => { throw new Error("Not the gate's request."); };
  for (const request of [get("https://portal.test/api/videos/v1/media"), get("https://portal.test/video"), get(URL_OF, { method: "POST" })]) assert.equal(await mediaZipGate(request, files, never), null);
  assert.equal(await mediaZipGate(get(), undefined, never), null, "no bucket: the route answers");
});
