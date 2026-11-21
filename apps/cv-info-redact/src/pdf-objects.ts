import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, PDFHexString, decodePDFRawStream, type PDFContext, type PDFObject } from "pdf-lib";
import { Refusal } from "./contract";

/** Small helpers over pdf-lib's object model. Anything unexpected is a refusal (unsupported_pdf), never a guess. */
export const deref = (ctx: PDFContext, o: PDFObject | undefined): PDFObject | undefined => (o instanceof PDFRef ? ctx.lookup(o) : o);
export const dict = (ctx: PDFContext, o: PDFObject | undefined): PDFDict | undefined => {
  const v = deref(ctx, o);
  if (v instanceof PDFDict) return v;
  if (v instanceof PDFStream) return v.dict;
  return undefined;
};
export const get = (ctx: PDFContext, d: PDFDict | undefined, key: string) => (d ? deref(ctx, d.get(PDFName.of(key))) : undefined);
export const num = (o: PDFObject | undefined, fallback = 0) => (o instanceof PDFNumber ? o.asNumber() : fallback);
export const nameOf = (o: PDFObject | undefined) => (o instanceof PDFName ? o.decodeText() : undefined);
export const nums = (ctx: PDFContext, o: PDFObject | undefined): number[] | undefined => {
  const v = deref(ctx, o);
  if (!(v instanceof PDFArray)) return undefined;
  return v.asArray().map(x => num(deref(ctx, x)));
};
export const textOf = (o: PDFObject | undefined) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : undefined);

/** Decoded bytes of a stream (any filter pdf-lib supports, else unsupported_pdf). */
export function streamBytes(s: PDFObject | undefined): Uint8Array {
  if (s instanceof PDFRawStream) {
    try { return decodePDFRawStream(s).decode(); } catch { throw new Refusal("unsupported_pdf", 422); }
  }
  const unencoded = (s as { getUnencodedContents?: () => Uint8Array } | undefined)?.getUnencodedContents;
  if (s instanceof PDFStream && unencoded) return unencoded.call(s);
  if (s instanceof PDFStream) return s.getContents();
  throw new Refusal("unsupported_pdf", 422);
}
