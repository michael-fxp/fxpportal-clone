/**
 * Issue #716: OpenNext's Workers adapter copies every response body into a new stream of unknown length, and Workers send such a stream chunked, ignoring a
 * `content-length` header. So a download that states its size (media.zip, a CV PDF) reached the browser with no total size and no progress. A Workers response
 * has a length only when its body is a `FixedLengthStream`, so worker.ts, after OpenNext, pipes a stated length through one.
 * Only a whole GET (no Range) answered 200 with a body, a plain whole-number length and no content encoding. Next.js's own pages (HTML, RSC) are left as they
 * are: their length is Next.js's to state. A body that turns out longer or shorter than stated fails the download rather than send other bytes.
 * Relative imports only: worker.ts bundles this file outside Next.js.
 */
type FixedLengthStreamClass = new (length: number) => TransformStream<Uint8Array, Uint8Array>;
const workersFixedLengthStream = (globalThis as { FixedLengthStream?: FixedLengthStreamClass }).FixedLengthStream;
const NEXT_PAGE = /^(text\/html|text\/x-component)/;

function statedLength(request: Request, response: Response): number | undefined {
  if (request.method !== "GET" || request.headers.has("range") || response.status !== 200 || !response.body) return undefined;
  const { headers } = response, stated = headers.get("content-length") ?? "", encoding = headers.get("content-encoding") ?? "identity";
  if (!/^\d+$/.test(stated) || encoding !== "identity" || NEXT_PAGE.test(headers.get("content-type") ?? "")) return undefined;
  return Number(stated);
}

export function withStatedLength(request: Request, response: Response, Fixed: FixedLengthStreamClass | undefined = workersFixedLengthStream): Response {
  const length = statedLength(request, response);
  if (!Fixed || length === undefined) return response;
  const fixed = new Fixed(length);
  response.body!.pipeTo(fixed.writable).catch(() => undefined);
  return new Response(fixed.readable, { status: response.status, statusText: response.statusText, headers: response.headers });
}
