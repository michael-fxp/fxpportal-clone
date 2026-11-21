import jpeg from "jpeg-js";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { MAX_IMAGE_HEIGHT, MAX_IMAGE_WIDTH, MAX_PAGES, MAX_PAGE_IMAGE_BYTES, Refusal } from "./contract";

/**
 * POST /assemble (plan 0113 "Partner copy = flattened pixels"): each JPEG is decoded to pixels and encoded again from the pixels only (no EXIF, XMP, comments, tables or
 * trailing bytes survive), then placed as the only content of a new page of the given size. The new PDF has no Info, no XMP and no other objects.
 */
const invalid = () => new Refusal("invalid_pages", 422);

export async function assemble(pages: Uint8Array[], sizes: unknown): Promise<Uint8Array> {
  if (!pages.length || pages.length > MAX_PAGES) throw invalid();
  if (!Array.isArray(sizes) || sizes.length !== pages.length) throw invalid();
  const dims = sizes.map(s => {
    if (!Array.isArray(s) || s.length !== 2 || !s.every(v => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 14400)) throw invalid();
    return s as [number, number];
  });
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (let i = 0; i < pages.length; i++) {
    const bytes = pages[i];
    if (bytes.length < 4 || bytes.length > MAX_PAGE_IMAGE_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw invalid();
    let raw: { width: number; height: number; data: Uint8Array };
    try {
      raw = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: (MAX_IMAGE_WIDTH * MAX_IMAGE_HEIGHT) / 1e6 + 0.01, maxMemoryUsageInMB: 128 });
    } catch { throw invalid(); }
    if (raw.width < 1 || raw.height < 1 || raw.width > MAX_IMAGE_WIDTH || raw.height > MAX_IMAGE_HEIGHT) throw invalid();
    const fresh = Uint8Array.from(jpeg.encode({ data: raw.data, width: raw.width, height: raw.height }, 85).data);
    const image = await doc.embedJpg(fresh);
    const [w, h] = dims[i];
    const page = doc.addPage([w, h]);
    page.drawImage(image, { x: 0, y: 0, width: w, height: h });
    // Only the image stays in the page resources (pdf-lib adds an empty Font and ExtGState dictionary).
    const xobjects = page.node.Resources()?.lookup(PDFName.of("XObject"), PDFDict);
    page.node.set(PDFName.of("Resources"), doc.context.obj({ XObject: xobjects }));
    page.node.delete(PDFName.of("Annots"));
  }
  return doc.save({ useObjectStreams: false });
}
