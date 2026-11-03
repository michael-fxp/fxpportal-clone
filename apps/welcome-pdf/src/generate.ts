import { renderWelcomePdf } from "./render";
import type { Env } from "./types";
import { ValidationError, parseWelcomeValues } from "./validate";

/**
 * The /generate handler of welcome-pdf (plan 0067), kept apart from index.ts because a Worker entry point may export handlers only. It makes the player's Welcome PDF and stores it in a public R2 bucket. One route, POST /generate, called by the portal through its service binding WELCOME_PDF
 * (the Worker has no public address, no route and no preview URL, so the binding is the only caller and needs no token). Body `{ portalUrl, playerEmail, contact }`, answer `{ url }`.
 * The object holds the player's email, the portal address and the support text, nothing else. Its key is 128 random bits in the path, one object per approval, and a lifecycle rule on
 * the bucket (set by the owner) deletes it after 30 days. Logs carry event names only: never the email, the contact or the link.
 */
export const KEY_PATTERN = /^welcome\/[0-9a-f]{32}\/FUTXPERFORM-Welcome-Guide\.pdf$/;
export const FILE_NAME = "FUTXPERFORM-Welcome-Guide.pdf";
const MAX_BODY_BYTES = 4 * 1024;

export const log = (event: string) => console.log(JSON.stringify({ event }));
export const json = (body: Record<string, unknown>, status: number) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** `welcome/<32 random hex>/FUTXPERFORM-Welcome-Guide.pdf`. */
export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `welcome/${[...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("")}/${FILE_NAME}`;
}

/** The public address of a key under the configured base, or undefined while the base is missing or not https. */
export function publicUrl(base: string | undefined, key: string): string | undefined {
  const trimmed = base?.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return undefined;
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}/${key}`;
  } catch { return undefined; }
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
  const key = newKey(), url = publicUrl(env.PUBLIC_BASE_URL, key);
  if (!url || !env.WELCOME_FILES) { log("welcome_pdf_unconfigured"); return json({ error: "The PDF could not be made." }, 500); }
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
    await env.WELCOME_FILES.put(key, bytes, { httpMetadata: { contentType: "application/pdf", contentDisposition: `inline; filename="${FILE_NAME}"`, cacheControl: "public, max-age=3600" } });
  } catch {
    log("welcome_pdf_store_failed");
    return json({ error: "The PDF could not be made." }, 500);
  }
  log("welcome_pdf_created");
  return json({ url }, 200);
}

