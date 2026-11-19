import { log, json } from "./generate";
import { renderLetterPdf } from "./render-letter";
import { ValidationError } from "./validate";
import { parseLetterValues } from "./validate-letter";

/**
 * POST /letter (issue #152): the Acceptance Letter PDF from the plan's letter snapshot. Body: `LetterValues` (types.ts) as JSON, every value already worded by the portal. Answer: the
 * PDF bytes (`application/pdf`), nothing stored. The portal attaches them to the letter email and renders again from the same frozen snapshot on a retry or a copy, so no file has to
 * be kept, linked or cleaned up. Same caller rule as /generate: only the portal's service binding WELCOME_PDF can reach this Worker. Logs carry event names only.
 */
export const LETTER_FILE_NAME = "FUTXPERFORM-Acceptance-Letter.pdf";
const MAX_LETTER_BYTES = 16 * 1024;

export async function letter(request: Request): Promise<Response> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_LETTER_BYTES) { log("letter_pdf_invalid"); return json({ error: "Invalid request." }, 413); }
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) { log("letter_pdf_invalid"); return json({ error: "Invalid request." }, 400); }
  let bytes: Uint8Array;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_LETTER_BYTES) throw new ValidationError("body too large");
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw new ValidationError("body must be JSON"); }
    bytes = await renderLetterPdf(parseLetterValues(body));
  } catch (error) {
    if (error instanceof ValidationError) { log("letter_pdf_invalid"); return json({ error: "Invalid request." }, 400); }
    log("letter_pdf_render_failed");
    return json({ error: "The PDF could not be made." }, 500);
  }
  log("letter_pdf_created");
  return new Response(bytes, { status: 200, headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${LETTER_FILE_NAME}"`, "cache-control": "no-store" } });
}
