import type { LetterValues } from "@/lib/letter-fields";

/**
 * The Acceptance Letter PDF from the welcome-pdf Worker (issue #152): POST /letter through the service binding WELCOME_PDF, the letter values (from the plan's letter snapshot) in,
 * the PDF bytes out. Nothing is stored: a retry or a copy renders again from the same frozen snapshot. Never throws: undefined (and a log with the event name only) when the Worker
 * is not bound or the call fails; the caller decides (production: the letter step fails and is retried; elsewhere: the plain letter).
 */
const LETTER_URL = "https://welcome-pdf.internal/letter";
const MAX_PDF_BYTES = 2 * 1024 * 1024;
const log = (event: string) => console.error(JSON.stringify({ event }));

export async function createLetterPdf(worker: Pick<Fetcher, "fetch"> | undefined, values: LetterValues): Promise<Uint8Array | undefined> {
  try {
    if (!worker) { log("letter_pdf_not_configured"); return undefined; }
    const response = await worker.fetch(LETTER_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(values), signal: AbortSignal.timeout(15_000) });
    if (!response.ok || !(response.headers.get("content-type") ?? "").startsWith("application/pdf")) { log("letter_pdf_failed"); return undefined; }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_PDF_BYTES || new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") { log("letter_pdf_failed"); return undefined; }
    return bytes;
  } catch { log("letter_pdf_failed"); return undefined; }
}
