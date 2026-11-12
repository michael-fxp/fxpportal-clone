import { renderWelcomePdf } from "./render";
import type { Env } from "./types";
import { ValidationError, parseWelcomeValues } from "./validate";

/**
 * The /generate handler of welcome-pdf (plan 0067), kept apart from index.ts because a Worker entry point may export handlers only. It makes the player's Welcome PDF and stores it in the
 * portal's EXISTING R2 bucket (WELCOME_FILES is the same bucket as the portal's PORTAL_FILES in each environment), which is PRIVATE and holds payment receipts. It therefore writes ONLY
 * under the key prefix `welcome/`, as `welcome/<32 random hex>.pdf` (128 random bits; receipts are `submissions/<id>/<random>.<ext>`, so the two can never collide), never reads and never
 * deletes. The public link is not made here: the PORTAL serves `/welcome/<id>.pdf` itself (GET only, welcome/ keys only, 404 after 30 days), so the bucket is never public.
 * Body `{ recipientName, portalUrl, playerEmail, contact }`, answer `{ id }`. The object holds the greeting name, the player's email, the portal address and the support text, nothing else.
 * An R2 lifecycle rule on the prefix `welcome/` (set by the owner) deletes it after 30 days. Logs carry event names only: never the email, the contact or the id.
 */
export const WELCOME_PREFIX = "welcome/";
/** The only key shape this Worker writes. */
export const KEY_PATTERN = /^welcome\/[0-9a-f]{32}\.pdf$/;
export const FILE_NAME = "FUTXPERFORM-Welcome-Guide.pdf";
const MAX_BODY_BYTES = 4 * 1024;

export const log = (event: string) => console.log(JSON.stringify({ event }));
export const json = (body: Record<string, unknown>, status: number) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** 128 random bits as 32 hex characters: the unguessable part of the link. */
export function newId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/** The object key of an id. The one place a key is built, and it refuses anything but 32 hex characters, so nothing outside `welcome/` can be written. */
export function keyFor(id: string): string {
  const key = `${WELCOME_PREFIX}${id}.pdf`;
  if (!KEY_PATTERN.test(key)) throw new Error("not a welcome key");
  return key;
}

async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw new ValidationError("body too large");
  try { return JSON.parse(text); } catch { throw new ValidationError("body must be JSON"); }
}

export async function generate(request: Request, env: Env): Promise<Response> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) { log("welcome_pdf_invalid"); return json({ error: "Invalid request." }, 413); }
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) { log("welcome_pdf_invalid"); return json({ error: "Invalid request." }, 400); }
  if (!env.WELCOME_FILES) { log("welcome_pdf_unconfigured"); return json({ error: "The PDF could not be made." }, 500); }
  const id = newId(), key = keyFor(id);
  let bytes: Uint8Array;
  try {
    const values = parseWelcomeValues(await readBody(request));
    bytes = await renderWelcomePdf(values);
  } catch (error) {
    if (error instanceof ValidationError) { log("welcome_pdf_invalid"); return json({ error: "Invalid request." }, 400); }
    log("welcome_pdf_render_failed");
    return json({ error: "The PDF could not be made." }, 500);
  }
  try {
    await env.WELCOME_FILES.put(key, bytes, { httpMetadata: { contentType: "application/pdf", contentDisposition: `inline; filename="${FILE_NAME}"` } });
  } catch {
    log("welcome_pdf_store_failed");
    return json({ error: "The PDF could not be made." }, 500);
  }
  log("welcome_pdf_created");
  return json({ id }, 200);
}
