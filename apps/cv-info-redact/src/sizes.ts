import { PDFDocument, type PDFPage } from "pdf-lib";
import { MAX_PAGES } from "./contract";

/** The visible size of a page in pt, as a reader shows it (crop box, rotation applied). */
export function pageSize(page: PDFPage): [number, number] {
  const box = page.getCropBox(), rot = ((page.getRotation().angle % 360) + 360) % 360;
  return rot === 90 || rot === 270 ? [box.height, box.width] : [box.width, box.height];
}

/**
 * Issue #742: the page sizes of a partner copy an admin uploads (a PDF that /redact never saw). Pure and Worker-safe (pdf-lib only), so the portal imports it through the package's
 * `./sizes` export. Null when the PDF cannot be read, is password protected, has no pages or has more than 20.
 */
export async function readPageSizes(bytes: Uint8Array): Promise<[number, number][] | null> {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false }), pages = doc.getPages();
    return pages.length > 0 && pages.length <= MAX_PAGES ? pages.map(pageSize) : null;
  } catch { return null; }
}
