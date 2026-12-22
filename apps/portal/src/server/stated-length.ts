/**
 * Issue #716: OpenNext's Workers adapter copies every response body into a new stream of unknown length, and Workers send such a stream chunked, ignoring a
 * `content-length` header. So a download that states its size (media.zip, a CV PDF) reached the browser with no total size and no progress. A Workers response
 * has a length only when its body is a `FixedLengthStream`, so worker.ts, after OpenNext, pipes a stated length through one.
 * Only a GET 200 with a body and a plain whole-number length. Next.js's own pages (HTML, RSC) are left as they are: their length is Next.js's to state. A body that
 * turns out longer or shorter than stated fails the download rather than send other bytes. Relative imports only: worker.ts bundles this file outside Next.js.
 */
type FixedLengthStreamClass = new (length: number) => TransformStream<Uint8Array, Uint8Array>;
const workersFixedLengthStream = (globalThis as { FixedLengthStream?: FixedLengthStreamClass }).FixedLengthStream;
const NEXT_PAGE = /^(text\/html|text\/x-component)/;

export function withStatedLength(request: Request, response: Response, Fixed: FixedLengthStreamClass | undefined = workersFixedLengthStream): Response {
  const stated = response.headers.get("content-length") ?? "";
  if (!Fixed || request.method !== "GET" || response.status !== 200 || !response.body || !/^\d+$/.test(stated) || NEXT_PAGE.test(response.headers.get("content-type") ?? "")) return response;
  const fixed = new Fixed(Number(stated));
  response.body.pipeTo(fixed.writable).catch(() => undefined);
  return new Response(fixed.readable, { status: response.status, statusText: response.statusText, headers: response.headers });
}
