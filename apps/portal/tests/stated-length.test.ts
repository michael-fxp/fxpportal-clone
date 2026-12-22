import assert from "node:assert/strict";
import test from "node:test";
import { withStatedLength } from "../src/server/stated-length";

/*
 * Issue #716: OpenNext copies every route's body into a new stream of unknown length, so Workers answer chunked and drop the Content-Length a route states (the
 * media.zip download had no total size). worker.ts gives a stated length back with FixedLengthStream. Node has no FixedLengthStream, so a stand-in records the length
 * it was given and checks the byte count as the Workers one does.
 */
const lengths: number[] = [];
class Fixed extends TransformStream<Uint8Array, Uint8Array> {
  constructor(length: number) {
    let seen = 0;
    super({ transform(chunk, controller) { seen += chunk.byteLength; controller.enqueue(chunk); }, flush() { if (seen !== length) throw new Error(`${seen} bytes, ${length} stated`); } });
    lengths.push(length);
  }
}
const BYTES = new Uint8Array(Array.from({ length: 300 }, (_, index) => index % 256));
const ZIP = { "content-type": "application/zip", "content-length": "300", "content-disposition": "attachment; filename=\"a.zip\"" };
const stream = () => new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(BYTES.slice(0, 100)); controller.enqueue(BYTES.slice(100)); controller.close(); } });
const request = (method = "GET") => new Request("https://portal.example/api/videos/v1/media.zip", { method });

test("a GET 200 stream that states its length goes out through a stream of that length, its bytes and headers unchanged", async () => {
  lengths.length = 0;
  const response = withStatedLength(request(), new Response(stream(), { headers: ZIP }), Fixed);
  assert.deepEqual(lengths, [300]);
  assert.equal(response.status, 200);
  assert.deepEqual(Object.fromEntries(response.headers), ZIP);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), BYTES);
});

test("a stated length that is wrong fails the download instead of sending a different archive", async () => {
  const response = withStatedLength(request(), new Response(stream(), { headers: { ...ZIP, "content-length": "301" } }), Fixed);
  await assert.rejects(response.arrayBuffer());
});

test("left as they are: no FixedLengthStream (next dev), HEAD, other statuses, no body, no or a malformed length, and Next.js's own HTML and RSC", () => {
  lengths.length = 0;
  const zip = (headers: Record<string, string> = ZIP, status = 200) => new Response(status === 304 ? null : stream(), { status, headers });
  const same = (method: string, response: Response) => assert.ok(withStatedLength(request(method), response, Fixed) === response, `${method} ${response.status}`);
  const plain = zip();
  assert.ok(withStatedLength(request(), plain, undefined) === plain, "no FixedLengthStream");
  same("HEAD", zip());
  same("POST", zip());
  for (const status of [206, 304, 404]) same("GET", zip(ZIP, status));
  same("GET", new Response(null, { headers: ZIP }));
  for (const length of [null, "", "-1", "1.5", "300, 300", "abc"]) {
    const headers: Record<string, string> = { "content-type": "application/zip" };
    if (length !== null) headers["content-length"] = length;
    same("GET", zip(headers));
  }
  for (const type of ["text/html; charset=utf-8", "text/x-component"]) same("GET", zip({ ...ZIP, "content-type": type }));
  assert.deepEqual(lengths, [], "no stream made");
});
