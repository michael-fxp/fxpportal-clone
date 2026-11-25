import { EncryptedPDFError, PDFDocument } from "pdf-lib";
import { MAX_PAGES, Refusal } from "./contract";
import { Scanner } from "./extract";
import { buildLines } from "./lines";

/**
 * Issue #235: reads a PDF's text layer as rows, for the portal's CV prefill. It reuses this Worker's content interpreter (`Scanner`) and line builder (`buildLines`); nothing is redacted or written.
 * Pure and Worker-safe (pdf-lib only), so the portal imports it directly through the package's `./text` export. No OCR: a scanned or image-only PDF answers `no_text_layer`.
 */
export type PdfTextRefusal = "no_text_layer" | "invalid_pdf" | "unsupported_pdf" | "too_large";
/** `rows` are the page's text rows from top to bottom, page after page; each row holds its segments from left to right (a gap wider than 3 font sizes starts a new segment, as in columns). */
export type PdfText = { ok: true; rows: string[][] } | { ok: false; reason: PdfTextRefusal };

/** Fewer visible characters than this (whitespace not counted) is no usable text layer. */
export const MIN_TEXT_CHARS = 40;

export async function readPdfText(bytes: Uint8Array): Promise<PdfText> {
  let doc: PDFDocument;
  try { doc = await PDFDocument.load(bytes, { updateMetadata: false }); } catch (error) { return { ok: false, reason: error instanceof EncryptedPDFError ? "unsupported_pdf" : "invalid_pdf" }; }
  if (doc.isEncrypted) return { ok: false, reason: "unsupported_pdf" };
  let pages;
  try { pages = doc.getPages(); } catch { return { ok: false, reason: "invalid_pdf" }; }
  if (!pages.length) return { ok: false, reason: "invalid_pdf" };
  if (pages.length > MAX_PAGES) return { ok: false, reason: "too_large" };
  const scanner = new Scanner(doc.context);
  let scans;
  try { scans = pages.map((page, index) => scanner.scanPage(page, index)); } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.code === "no_text_layer" || error.code === "too_large" ? error.code : "unsupported_pdf" };
    return { ok: false, reason: "invalid_pdf" };
  }
  const runs = scans.flatMap(scan => scan.runs);
  const shown = runs.reduce((count, run) => count + run.chars.filter(char => char.ch.trim()).length, 0);
  const unmapped = scans.reduce((count, scan) => count + scan.unmapped, 0);
  // Mostly glyphs without Unicode is text that cannot be read (a scan with a broken OCR layer, or a font without a map).
  if (shown < MIN_TEXT_CHARS || unmapped > shown) return { ok: false, reason: "no_text_layer" };
  const rows = new Map<string, string[]>();
  for (const line of buildLines(runs)) {
    const text = line.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const key = `${line.page}:${line.angle}:${line.row}`;
    (rows.get(key) ?? rows.set(key, []).get(key)!).push(text);
  }
  return { ok: true, rows: [...rows.values()] };
}
