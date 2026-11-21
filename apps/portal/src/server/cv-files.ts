import { attachmentDisposition, inlineDisposition } from "@/lib/player-approvals";

/**
 * CV PDFs in the private bucket (plan 0075). The key is `cv/<contact id>/<32 hex>.pdf`: the player's file name is never part of it. Older PDFs stay in the bucket, unserved, with no lifecycle rule on `cv/`.
 * Only the routes that checked the session call `serveCvFile`, and it answers only a key of the exact shape, under that contact's folder. The headers are the Welcome PDF's, without its expiry: the session is the credential here.
 */
const KEY = /^cv\/([A-Za-z0-9_-]{1,120})\/[0-9a-f]{32}\.pdf$/;
const HEADERS = {
  "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow, noarchive", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; frame-ancestors 'self'",
} as const;

export const newCvKey = (contactId: string) => `cv/${contactId}/${crypto.randomUUID().replaceAll("-", "")}.pdf`;

export const cvNotFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "private, no-store", "x-robots-tag": "noindex", "content-type": "text/plain; charset=utf-8" } });

export async function storeCvFile(files: Pick<R2Bucket, "put">, key: string, file: Blob) {
  await files.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: "application/pdf" } });
}

/** `disposition: "attachment"` (with `?download=1`, plan 0113) saves the original under its name; the default opens it inline. */
export async function serveCvFile(files: Pick<R2Bucket, "get"> | undefined, row: { contact_id: string; file_key: string | null; file_name: string | null } | null, { disposition = "inline" }: { disposition?: "inline" | "attachment" } = {}): Promise<Response> {
  if (!files || !row?.file_key || KEY.exec(row.file_key)?.[1] !== row.contact_id) return cvNotFound();
  let object: R2ObjectBody | null;
  try { object = await files.get(row.file_key); } catch { console.error(JSON.stringify({ event: "cv_file_read_failed" })); return cvNotFound(); }
  if (!object) return cvNotFound();
  if (object.httpMetadata?.contentType !== "application/pdf") { await object.body.cancel().catch(() => undefined); return cvNotFound(); }
  return new Response(object.body, { headers: { ...HEADERS, "content-type": "application/pdf", "content-disposition": (disposition === "attachment" ? attachmentDisposition : inlineDisposition)(row.file_name || "cv.pdf"), "content-length": String(object.size) } });
}

/**
 * A partner copy or redacted copy (plan 0113), already read from R2 by the caller: the same headers, `application/pdf` checked, under a neutral name ("CV.pdf" by default), never the player's file name.
 * `extra` adds headers (for example `X-Copy-Sha256` for an admin's review).
 */
export async function serveRedactedCv(object: R2ObjectBody | null, { name = "CV.pdf", extra = {} }: { name?: string; extra?: Record<string, string> } = {}): Promise<Response | null> {
  if (!object) return null;
  if (object.httpMetadata?.contentType !== "application/pdf") { await object.body.cancel().catch(() => undefined); return null; }
  return new Response(object.body, { headers: { ...HEADERS, "content-type": "application/pdf", "content-disposition": inlineDisposition(name), "content-length": String(object.size), ...extra } });
}

/** The partner page's answer when no confirmed copy can be served: 503, never cached, not indexed. */
export const cvUnavailable = () => new Response("CV not available", { status: 503, headers: { "cache-control": "no-store", "x-robots-tag": "noindex", "content-type": "text/plain; charset=utf-8" } });
