import { zipLength, zipStream, zipText } from "./zip-stream";
import type { ZipEntry } from "./zip-stream";

/**
 * Issue #820: Download all, in the Worker entry (worker.ts) past OpenNext. OpenNext's Workers adapter copies a response body into a new stream as fast as it can read it, without
 * waiting for the browser, so the whole archive ended up in memory (a Worker has 128 MB; 80 clips are up to 8 GB).
 * 1. The request goes to the portal's own route with `PLAN_HEADER`: it checks the session, the access and the files as always, and answers what the archive holds, not its bytes.
 * 2. This gate writes the archive from R2 straight to the browser, at the browser's speed. The plan is replaced here, and names only files the asker may download. Any other answer (401, 404, 409, ...) goes back as is.
 * Without the gate (`next dev`, the tests) the route streams the archive itself. Relative imports only: worker.ts bundles this file outside Next.js.
 */
export const PLAN_HEADER = "x-fxp-media-plan", PLAN_TYPE = "application/vnd.fxp.media-plan+json";
const MEDIA_ZIP_PATH = /^\/api\/videos\/[^/]+\/media\.zip$/;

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

/** The archive as a response, with its exact size stated. */
export function zipResponse(plan: readonly PlannedEntry[], files: PlanFiles | undefined, from: Headers): Response {
  const entries = zipEntries(plan, files), headers = new Headers(from);
  headers.set("content-type", "application/zip");
  headers.set("content-length", String(zipLength(entries)));
  return new Response(zipStream(entries, { onBroken: () => console.warn(JSON.stringify({ event: "video_download_broken" })) }), { headers });
}

/** The answer to a GET of media.zip, or null when the request is anything else (it goes to Next.js unchanged). */
export async function mediaZipGate(request: Request, files: PlanFiles | undefined, portal: (request: Request) => Promise<Response>): Promise<Response | null> {
  if (!files || request.method !== "GET" || !MEDIA_ZIP_PATH.test(new URL(request.url).pathname)) return null;
  const asked = new Headers(request.headers);
  asked.set(PLAN_HEADER, "1");
  const answer = await portal(new Request(request, { headers: asked }));
  if (answer.status !== 200 || !answer.headers.get("content-type")?.startsWith(PLAN_TYPE)) return answer;
  return zipResponse(await answer.json() as PlannedEntry[], files, answer.headers);
}
