import { zipLength, zipStream, zipText } from "./zip-stream";
import type { ZipEntry } from "./zip-stream";

/**
 * Issue #820: Download all, in the Worker entry (worker.ts) past OpenNext. OpenNext's Workers adapter copies a response body into a new stream as fast as it can read it, without
 * waiting for the browser, so the whole archive ended up in memory (a Worker has 128 MB; 80 clips are up to 8 GB).
 * 1. The request goes to the portal's own route with a new random ticket in `PLAN_HEADER`: it checks the session, the access and the files as always.
 * 2. The route leaves what the archive holds (the plan) in this isolate's memory, under that ticket, and answers the headers alone.
 * 3. This gate takes the plan and writes the archive from R2 straight to the browser, at the browser's speed. Any other answer (401, 404, 409, ...) goes back as is.
 * The plan names R2 keys, which hold the player's GHL contact id. It is never in a response, on any path: a ticket the gate did not make opens nothing, and the archive is streamed
 * by the route itself, as it is without the gate (`next dev`, the tests). Relative imports only: worker.ts bundles this file outside Next.js.
 */
export const PLAN_HEADER = "x-fxp-media-plan";
// worker.ts and Next.js each bundle a copy of this file, so the waiting tickets are on the isolate's global object, not in a module variable.
const WAITING = Symbol.for("fxp.media-zip.plans");
const waiting = () => ((globalThis as { [WAITING]?: Map<string, readonly PlannedEntry[] | null> })[WAITING] ??= new Map());

/** The route's side: hands the plan to the gate that made `ticket`. False when no gate is waiting for it (a header from outside, or no gate): the route streams the archive itself. */
export function handOverPlan(ticket: string | null | undefined, plan: readonly PlannedEntry[]): boolean {
  if (!ticket || waiting().get(ticket) !== null) return false;
  waiting().set(ticket, plan);
  return true;
}
/** Every way to write the archive's address: any case, percent-encoding, doubled or trailing slashes, a suffix such as `.rsc`. A wider match costs nothing: with no plan handed over, the answer goes back as is. */
function isMediaZip(url: string): boolean {
  let path = new URL(url).pathname;
  try { path = decodeURIComponent(path); } catch { /* not valid percent-encoding: matched as written */ }
  return /\/media\.zip/i.test(path);
}
/** The request without a `PLAN_HEADER` from outside. */
export function withoutPlanHeader(request: Request): Request {
  if (!request.headers.has(PLAN_HEADER)) return request;
  const headers = new Headers(request.headers);
  headers.delete(PLAN_HEADER);
  return new Request(request, { headers });
}

/** One entry of the archive: a stored file, read only if it is still the one that was measured (its etag), or a text written by the portal. */
export type PlannedEntry = { name: string; size: number; key: string; etag: string } | { name: string; text: string };
export type PlanFiles = Pick<R2Bucket, "get">;

export const zipEntries = (plan: readonly PlannedEntry[], files: PlanFiles | undefined): ZipEntry[] => plan.map(item => ("text" in item ? zipText(item.name, item.text) : {
  name: item.name, size: item.size,
  // Only this entry's object, and only if it is the one measured: a file replaced in between breaks the download instead of writing a wrong archive.
  open: async () => {
    const object = await files?.get(item.key, { onlyIf: { etagMatches: item.etag } });
    if (!object || !("body" in object)) throw new Error("A file changed while the ZIP was made.");
    return object.body;
  },
}));

/** The archive as a response, with its exact size stated. A HEAD gets the headers alone, and reads no file. */
export function zipResponse(plan: readonly PlannedEntry[], files: PlanFiles | undefined, from: Headers, method = "GET"): Response {
  const entries = zipEntries(plan, files), headers = new Headers(from);
  headers.set("content-type", "application/zip");
  headers.set("content-length", String(zipLength(entries)));
  return new Response(method === "HEAD" ? null : zipStream(entries, { onBroken: () => console.warn(JSON.stringify({ event: "video_download_broken" })) }), { headers });
}

/** The answer to a GET or HEAD of media.zip, or null when the request is anything else (it goes to Next.js unchanged). */
export async function mediaZipGate(request: Request, files: PlanFiles | undefined, portal: (request: Request) => Promise<Response>): Promise<Response | null> {
  if (!files || !["GET", "HEAD"].includes(request.method) || !isMediaZip(request.url)) return null;
  const ticket = crypto.randomUUID(), headers = new Headers(request.headers), plans = waiting();
  headers.set(PLAN_HEADER, ticket);
  plans.set(ticket, null);
  try {
    const answer = await portal(new Request(request, { headers })), plan = plans.get(ticket);
    return plan && answer.status === 200 ? zipResponse(plan, files, answer.headers, request.method) : answer;
  } finally { plans.delete(ticket); }
}
