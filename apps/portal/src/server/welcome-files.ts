import { WELCOME_DOWNLOAD_NAME, WELCOME_MAX_AGE_MS, welcomeKey } from "@/lib/welcome-link";

/**
 * GET /welcome/<id>.pdf (plan 0067): the player's Welcome PDF, served by the portal from its private R2 bucket so the bucket itself never has to be public. No sign-in: the 128-bit id in
 * the address is the credential, and the link is in the approval email only. It answers ONLY a key of the exact shape `welcome/<32 hex>.pdf`: anything else (another prefix, a receipt's
 * `submissions/...` key, a path trick, a wrong length, a listing) is the same bare 404 and the bucket is not even asked. An object older than 30 days is a 404 too, so the link dies
 * before the bucket's lifecycle rule (the owner's) has removed the file. Only GET (HEAD is the framework's, the same answer without a body); never lists, writes or deletes. No event is
 * logged with the id. The response is `inline` under a fixed name, `private, no-store`, `noindex`, `nosniff`, `no-referrer`.
 */
const HEADERS = {
  "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow, noarchive", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; frame-ancestors 'self'",
} as const;

const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "private, no-store", "x-robots-tag": "noindex", "content-type": "text/plain; charset=utf-8" } });

export async function serveWelcome(files: Pick<R2Bucket, "get"> | undefined, file: string, now: () => number = Date.now): Promise<Response> {
  const key = welcomeKey(file);
  if (!key || !files) return notFound();
  let object: R2ObjectBody | null;
  try { object = await files.get(key); } catch { console.error(JSON.stringify({ event: "welcome_file_read_failed" })); return notFound(); }
  if (!object) return notFound();
  // The Worker stores it as application/pdf; anything else under this prefix is not ours to serve.
  if (object.httpMetadata?.contentType !== "application/pdf") return notFound();
  if (now() - object.uploaded.getTime() >= WELCOME_MAX_AGE_MS) { await object.body.cancel().catch(() => undefined); return notFound(); }
  return new Response(object.body, { headers: { ...HEADERS, "content-type": "application/pdf", "content-disposition": `inline; filename="${WELCOME_DOWNLOAD_NAME}"`, "content-length": String(object.size) } });
}
