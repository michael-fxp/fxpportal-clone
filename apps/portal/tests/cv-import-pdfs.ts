import { PDFDocument, StandardFonts } from "pdf-lib";

/**
 * Issue #235: sample CV PDFs made in the test, so no real player's CV is ever in the repo. `textPdf` draws each row's segments as columns (one text layer, Helvetica);
 * `imagePdf` is a scan: one image and no text at all.
 */
export async function textPdf(rows: readonly (readonly string[])[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
  let page = doc.addPage([595, 842]), y = 800;
  for (const row of rows) {
    if (y < 60) { page = doc.addPage([595, 842]); y = 800; }
    row.forEach((segment, at) => page.drawText(segment, { x: 50 + at * 200, y, size: 11, font }));
    y -= 18;
  }
  return doc.save();
}

/** A 1x1 PNG drawn over the page: a scan has pixels, not text. */
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), c => c.charCodeAt(0));
export async function imagePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842]);
  page.drawImage(await doc.embedPng(PNG), { x: 0, y: 0, width: 595, height: 842 });
  return doc.save();
}

/** A one-page CV with a summary paragraph, facts as "Label: value" and a career section. */
export const SAMPLE_CV_ROWS = [
  ["Sample Player"], ["Centre back"],
  ["PROFILE"], ["A commanding centre back who reads the game well and is strong in the air."],
  ["Date of birth: 14/03/2005"], ["Nationality: Brazilian, Portuguese"], ["Height: 1.82 m"], ["Preferred foot: Right"],
  ["CAREER HISTORY"], ["2024 - Present", "SC Exemplo", "Portugal"], ["2022 - 2024 FC Example (Portugal)"],
  ["LANGUAGES"], ["Portuguese, English"],
] as const;
export const pdfFile = (bytes: Uint8Array, name = "my-cv.pdf") => new File([bytes], name, { type: "application/pdf" });
