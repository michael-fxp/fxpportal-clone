import { Font, type FontNames } from "@pdf-lib/standard-fonts";
import { PDFArray, PDFDict, PDFName, PDFStream, type PDFContext } from "pdf-lib";
import { Refusal } from "./contract";
import { baseEncoding, glyphToUnicode } from "./encodings";
import { Bytes, parseContent } from "./lexer";
import { deref, dict, get, nameOf, num, nums, streamBytes } from "./pdf-objects";

/** One decoded character code of a shown string. */
export type Glyph = { code: number; bytes: number; text: string | undefined; width: number };
export type FontInfo = {
  kind: "simple" | "type0" | "type3";
  /** Splits a string's bytes into codes, with Unicode (undefined = unmapped) and width in text space per unit font size. */
  decode(bytes: Uint8Array): Glyph[];
  hasToUnicode: boolean;
  /** Type 3 only: the glyph procedures, checked for text. */
  charProcs?: PDFStream[];
};

type Range = { lo: number; hi: number; bytes: number };
type CMap = { ranges: Range[]; map: Map<number, string> ; cid: Map<number, number>; cidRanges: { lo: number; hi: number; cid: number }[] };

const hexOf = (o: unknown) => (o instanceof Bytes ? o.bytes : undefined);
const toInt = (b: Uint8Array) => b.reduce((v, x) => v * 256 + x, 0);
const utf16 = (b: Uint8Array) => { let s = ""; for (let k = 0; k + 1 < b.length; k += 2) s += String.fromCharCode(b[k] * 256 + b[k + 1]); if (b.length % 2) s += String.fromCharCode(b[b.length - 1]); return s; };

/** Parses a CMap stream (ToUnicode or an embedded encoding CMap): codespace ranges, bfchar/bfrange and cidchar/cidrange. */
export function parseCMap(data: Uint8Array): CMap {
  const cmap: CMap = { ranges: [], map: new Map(), cid: new Map(), cidRanges: [] };
  let ops;
  try { ops = parseContent(data); } catch { throw new Refusal("unsupported_pdf", 422); }
  for (const { op, args } of ops) {
    if (op === "endcodespacerange") {
      for (let k = 0; k + 1 < args.length; k += 2) { const lo = hexOf(args[k]), hi = hexOf(args[k + 1]); if (lo && hi) cmap.ranges.push({ lo: toInt(lo), hi: toInt(hi), bytes: lo.length }); }
    } else if (op === "endbfchar") {
      for (let k = 0; k + 1 < args.length; k += 2) { const src = hexOf(args[k]), dst = hexOf(args[k + 1]); if (src && dst) cmap.map.set(toInt(src), utf16(dst)); }
    } else if (op === "endbfrange") {
      for (let k = 0; k + 2 < args.length; k += 3) {
        const lo = hexOf(args[k]), hi = hexOf(args[k + 1]), dst = args[k + 2];
        if (!lo || !hi) continue;
        const a = toInt(lo), b = Math.min(toInt(hi), a + 65535);
        if (Array.isArray(dst)) dst.forEach((d, j) => { const h = hexOf(d); if (h && a + j <= b) cmap.map.set(a + j, utf16(h)); });
        else { const h = hexOf(dst); if (!h) continue; for (let c = a; c <= b; c++) { const out = h.slice(); let carry = c - a; for (let x = out.length - 1; x >= 0 && carry; x--) { const v = out[x] + carry; out[x] = v & 255; carry = v >> 8; } cmap.map.set(c, utf16(out)); } }
      }
    } else if (op === "endcidchar") {
      for (let k = 0; k + 1 < args.length; k += 2) { const src = hexOf(args[k]); if (src && typeof args[k + 1] === "number") cmap.cid.set(toInt(src), args[k + 1] as number); }
    } else if (op === "endcidrange") {
      for (let k = 0; k + 2 < args.length; k += 3) { const lo = hexOf(args[k]), hi = hexOf(args[k + 1]); if (lo && hi && typeof args[k + 2] === "number") cmap.cidRanges.push({ lo: toInt(lo), hi: toInt(hi), cid: args[k + 2] as number }); }
    }
  }
  return cmap;
}

const STANDARD14: Record<string, FontNames> = {};
for (const n of ["Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique", "Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique", "Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic", "Symbol", "ZapfDingbats"]) STANDARD14[n] = n as FontNames;
for (const [alias, n] of Object.entries({ Arial: "Helvetica", "Arial,Bold": "Helvetica-Bold", "Arial,Italic": "Helvetica-Oblique", "Arial,BoldItalic": "Helvetica-BoldOblique", TimesNewRoman: "Times-Roman", "TimesNewRoman,Bold": "Times-Bold", CourierNew: "Courier" })) STANDARD14[alias] = n as FontNames;
const metrics = new Map<string, Font>();
const standardFont = (base: string | undefined) => {
  const key = base?.replace(/^[A-Z]{6}\+/, "");
  const n = key ? STANDARD14[key] : undefined;
  if (!n) return undefined;
  if (!metrics.has(n)) metrics.set(n, Font.load(n));
  return metrics.get(n);
};

const cache = new WeakMap<PDFDict, FontInfo>();

export function loadFont(ctx: PDFContext, fontDict: PDFDict): FontInfo {
  const hit = cache.get(fontDict);
  if (hit) return hit;
  const info = build(ctx, fontDict);
  cache.set(fontDict, info);
  return info;
}

function toUnicodeOf(ctx: PDFContext, d: PDFDict): CMap | undefined {
  const tu = deref(ctx, d.get(PDFName.of("ToUnicode")));
  return tu instanceof PDFStream ? parseCMap(streamBytes(tu)) : undefined;
}

function build(ctx: PDFContext, d: PDFDict): FontInfo {
  const subtype = nameOf(get(ctx, d, "Subtype"));
  const tu = toUnicodeOf(ctx, d);
  if (subtype === "Type0") return type0(ctx, d, tu);
  const base = nameOf(get(ctx, d, "BaseFont"));
  const encObj = get(ctx, d, "Encoding");
  const descriptor = dict(ctx, get(ctx, d, "FontDescriptor"));
  const embedded = !!descriptor && ["FontFile", "FontFile2", "FontFile3"].some(k => descriptor.has(PDFName.of(k)));
  let names: (string | undefined)[] | undefined;
  if (encObj instanceof PDFName) names = baseEncoding(encObj.decodeText()).slice();
  else if (encObj instanceof PDFDict) {
    names = baseEncoding(nameOf(get(ctx, encObj, "BaseEncoding"))).slice();
    const diff = get(ctx, encObj, "Differences");
    if (diff instanceof PDFArray) {
      let code = 0;
      for (const item of diff.asArray()) { const v = deref(ctx, item); const n = nameOf(v); if (n === undefined) code = num(v); else names[code++] = n; }
    }
  } else if (!embedded && subtype !== "Type3") names = baseEncoding(undefined).slice(); // a standard font with its built-in (Latin) encoding
  const firstChar = num(get(ctx, d, "FirstChar"));
  const widths = nums(ctx, get(ctx, d, "Widths"));
  const missing = num(get(ctx, descriptor, "MissingWidth"));
  const std = standardFont(base);
  const fontMatrix = subtype === "Type3" ? nums(ctx, get(ctx, d, "FontMatrix")) ?? [0.001] : undefined;
  const scale = fontMatrix ? fontMatrix[0] : 0.001;
  const glyphWidth = (code: number) => {
    const w = widths?.[code - firstChar];
    if (w !== undefined) return w * scale;
    const name = names?.[code];
    const sw = std && name ? std.getWidthOfGlyph(name) : undefined;
    if (typeof sw === "number") return sw / 1000;
    return (widths ? missing : 500) * 0.001;
  };
  let charProcs: PDFStream[] | undefined;
  if (subtype === "Type3") {
    const procs = dict(ctx, get(ctx, d, "CharProcs"));
    charProcs = procs ? procs.values().map(v => deref(ctx, v)).filter((v): v is PDFStream => v instanceof PDFStream) : [];
  }
  return {
    kind: subtype === "Type3" ? "type3" : "simple", hasToUnicode: !!tu, charProcs,
    decode(bytes) {
      return Array.from(bytes, code => {
        let text = tu?.map.get(code);
        if (text === undefined && names) { const n = names[code]; text = n === undefined ? undefined : glyphToUnicode(n); }
        return { code, bytes: 1, text, width: glyphWidth(code) };
      });
    },
  };
}

function type0(ctx: PDFContext, d: PDFDict, tu: CMap | undefined): FontInfo {
  const enc = get(ctx, d, "Encoding");
  let encoding: CMap | undefined;
  const encName = nameOf(enc);
  if (enc instanceof PDFStream) encoding = parseCMap(streamBytes(enc));
  else if (encName !== "Identity-H" && encName !== "Identity-V") throw new Refusal("unsupported_pdf", 422);
  if (encName === "Identity-V") throw new Refusal("unsupported_pdf", 422);
  const descendants = get(ctx, d, "DescendantFonts");
  const cidFont = descendants instanceof PDFArray ? dict(ctx, descendants.get(0)) : undefined;
  if (!cidFont) throw new Refusal("unsupported_pdf", 422);
  const dw = num(get(ctx, cidFont, "DW"), 1000);
  const widths = new Map<number, number>();
  const w = get(ctx, cidFont, "W");
  if (w instanceof PDFArray) {
    const items = w.asArray().map(x => deref(ctx, x));
    for (let k = 0; k < items.length;) {
      const first = num(items[k]); const next = items[k + 1];
      if (next instanceof PDFArray) { next.asArray().forEach((x, j) => widths.set(first + j, num(deref(ctx, x)))); k += 2; }
      else { const last = num(next), width = num(items[k + 2]); for (let c = first; c <= last && c - first < 65536; c++) widths.set(c, width); k += 3; }
    }
  }
  const ranges = encoding?.ranges.length ? encoding.ranges : tu?.ranges.length && !encoding ? tu.ranges : [{ lo: 0, hi: 0xffff, bytes: 2 }];
  const cidOf = (code: number) => {
    if (!encoding) return code;
    const direct = encoding.cid.get(code);
    if (direct !== undefined) return direct;
    const r = encoding.cidRanges.find(x => code >= x.lo && code <= x.hi);
    return r ? r.cid + code - r.lo : 0;
  };
  return {
    kind: "type0", hasToUnicode: !!tu,
    decode(bytes) {
      const out: Glyph[] = [];
      for (let k = 0; k < bytes.length;) {
        let len = 0, code = 0;
        for (let l = 1; l <= 4 && k + l <= bytes.length; l++) {
          const c = toInt(bytes.subarray(k, k + l));
          if (ranges.some(r => r.bytes === l && c >= r.lo && c <= r.hi)) { len = l; code = c; break; }
        }
        if (!len) { len = Math.min(2, bytes.length - k); code = toInt(bytes.subarray(k, k + len)); }
        k += len;
        const cid = cidOf(code);
        out.push({ code, bytes: len, text: tu?.map.get(code), width: (widths.get(cid) ?? dw) / 1000 });
      }
      return out;
    },
  };
}
