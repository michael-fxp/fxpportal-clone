import { PDFDict, PDFName, PDFRef, PDFStream, type PDFContext, type PDFPage } from "pdf-lib";
import { Refusal } from "./contract";
import { loadFont, type FontInfo } from "./fonts";
import { Bytes, LexError, Name, parseContent, type Operand, type Operation } from "./lexer";
import { deref, dict, get, nameOf, nums, streamBytes } from "./pdf-objects";

/**
 * Content interpreter (PDF 32000-1 8 and 9): walks a page's content, every Form XObject it draws and every tiling pattern it paints with, and records each text-showing
 * operation as a Run: its text per glyph, its position on the page (default user space), the box it covers and the same-width replacement that keeps the following text in place.
 */
export type M = [number, number, number, number, number, number];
const I: M = [1, 0, 0, 1, 0, 0];
export const mul = (a: M, b: M): M => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const apply = (m: M, x: number, y: number): [number, number] => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];

/** A content stream that can be edited: the page's (all /Contents parts joined) or a Form / pattern stream (by reference). */
export type Source = { key: string; bytes: Uint8Array; ops: Operation[]; ref?: PDFRef; stream?: PDFStream };
export type Char = { ch: string; a0: number; a1: number };
export type Run = {
  source: Source; opIndex: number; page: number;
  chars: Char[]; baseline: number; angle: number; size: number;
  /** Device box [x0,y0,x1,y1] on the page, undefined inside patterns (painted elsewhere). */
  box?: [number, number, number, number];
  /** Same-width replacement, or undefined when the displacement cannot be reproduced (matched = unsupported_pdf). */
  replacement?: string;
  renderMode: number;
};
export type PageScan = { runs: Run[]; textOps: number; images: number; unmapped: number };

type TextState = { font?: FontInfo; size: number; tc: number; tw: number; th: number; tl: number; rise: number; mode: number };
type GState = { ctm: M; text: TextState };

const fmt = (n: number) => (Math.abs(n) < 1e-6 ? "0" : Number(n.toFixed(4)).toString());

export class Scanner {
  readonly sources = new Map<string, Source>();
  private procChecked = new WeakSet<FontInfo>();
  /** Private-use glyphs seen per font: up to 3 in a font with ToUnicode are allowed (icons), plan 0113. */
  private pua = new WeakMap<FontInfo, number>();
  constructor(readonly ctx: PDFContext) {}

  source(key: string, bytes: Uint8Array, ref?: PDFRef, stream?: PDFStream): Source {
    const hit = this.sources.get(key);
    if (hit) return hit;
    let ops: Operation[];
    try { ops = parseContent(bytes); } catch (e) { if (e instanceof LexError) throw new Refusal("unsupported_pdf", 422); throw e; }
    const s = { key, bytes, ops, ref, stream };
    this.sources.set(key, s);
    return s;
  }

  scanPage(page: PDFPage, index: number): PageScan {
    const contents = deref(this.ctx, page.node.get(PDFName.of("Contents")));
    const parts = contents === undefined ? [] : "asArray" in contents && typeof (contents as { asArray?: unknown }).asArray === "function" ? (contents as unknown as { asArray(): unknown[] }).asArray().map(x => deref(this.ctx, x as never)) : [contents];
    const chunks = parts.map(p => streamBytes(p as never));
    const joined = new Uint8Array(chunks.reduce((n, c) => n + c.length + 1, 0));
    let at = 0;
    for (const c of chunks) { joined.set(c, at); at += c.length; joined[at++] = 10; }
    const src = this.source(`page:${index}`, joined);
    const resources = dict(this.ctx, page.node.Resources() ?? page.node.getInheritableAttribute(PDFName.of("Resources")));
    const scan: PageScan = { runs: [], textOps: 0, images: 0, unmapped: 0 };
    this.walk(src, resources, I, index, scan, 0, true);
    return scan;
  }

  private walk(src: Source, resources: PDFDict | undefined, base: M, page: number, scan: PageScan, depth: number, boxes: boolean) {
    if (depth > 12) throw new Refusal("unsupported_pdf", 422);
    const ctx = this.ctx;
    const stack: GState[] = [];
    let gs: GState = { ctm: base, text: { size: 0, tc: 0, tw: 0, th: 1, tl: 0, rise: 0, mode: 0 } };
    let tm: M = I, tlm: M = I;
    const res = (cat: string, name: string) => dict(ctx, get(ctx, dict(ctx, get(ctx, resources, cat)), name)) ;
    const resStream = (cat: string, name: string) => { const d = dict(ctx, get(ctx, resources, cat)); const raw = d?.get(PDFName.of(name)); const s = deref(ctx, raw); return { ref: raw instanceof PDFRef ? raw : undefined, stream: s instanceof PDFStream ? s : undefined }; };
    const n = (o: Operand | undefined) => (typeof o === "number" ? o : 0);

    const show = (opIndex: number, items: Operand[]) => {
      const t = gs.text, font = t.font;
      scan.textOps++;
      if (!font) throw new Refusal("unsupported_pdf", 422);
      if (font.kind === "type3") this.checkProcs(font);
      const startTm = tm;
      const chars: Char[] = [];
      let tx = 0, glyphs = 0;
      const m0 = mul(startTm, gs.ctm);
      const d0 = [m0[0], m0[1]], len = Math.hypot(d0[0], d0[1]) || 1;
      const dir: [number, number] = [d0[0] / len, d0[1] / len];
      const along = (x: number, y: number) => x * dir[0] + y * dir[1];
      let minX = Infinity, maxX = -Infinity;
      for (const item of items) {
        if (typeof item === "number") { tx += (-item / 1000) * t.size * t.th; continue; }
        if (!(item instanceof Bytes)) continue;
        for (const g of font.decode(item.bytes)) {
          glyphs++;
          const adv = (g.width * t.size + t.tc + (g.bytes === 1 && g.code === 32 ? t.tw : 0)) * t.th;
          const p0 = apply(m0, tx, t.rise), p1 = apply(m0, tx + adv, t.rise);
          const text = g.text;
          if (text === undefined || text === "" || text === "�") scan.unmapped++;
          else if ([...text].some(c => { const cp = c.codePointAt(0)!; return (cp >= 0xe000 && cp <= 0xf8ff) || cp >= 0xf0000; })) { const seen = this.pua.get(font) ?? 0; this.pua.set(font, seen + 1); if (!font.hasToUnicode || seen >= 3) scan.unmapped++; }
          const a0 = along(...p0), a1 = along(...p1);
          for (const ch of text ?? "") chars.push({ ch: ch === " " ? " " : ch, a0, a1 });
          minX = Math.min(minX, tx, tx + adv); maxX = Math.max(maxX, tx, tx + adv);
          tx += adv;
        }
      }
      tm = mul([1, 0, 0, 1, tx, 0], startTm);
      const mFull = mul(startTm, gs.ctm);
      const origin = apply(mFull, 0, t.rise);
      const vlen = Math.hypot(mFull[2], mFull[3]);
      const size = Math.abs(t.size) * vlen;
      const baseline = origin[0] * -dir[1] + origin[1] * dir[0];
      const angle = Math.round((Math.atan2(dir[1], dir[0]) * 180) / Math.PI);
      let box: Run["box"];
      if (boxes && glyphs && Number.isFinite(minX)) {
        const lo = t.rise - 0.3 * Math.abs(t.size), hi = t.rise + 1.0 * Math.abs(t.size);
        const pts = [apply(mFull, minX, lo), apply(mFull, maxX, lo), apply(mFull, minX, hi), apply(mFull, maxX, hi)];
        box = [Math.min(...pts.map(p => p[0])) - 1, Math.min(...pts.map(p => p[1])) - 1, Math.max(...pts.map(p => p[0])) + 1, Math.max(...pts.map(p => p[1])) + 1];
      }
      const det = mFull[0] * mFull[3] - mFull[1] * mFull[2];
      let replacement: string | undefined;
      if (Math.abs(det) > 1e-12 || tx === 0) {
        if (t.th === 0 || tx === 0) replacement = "";
        else if (t.size !== 0) replacement = `[${fmt(-(tx / t.th) / t.size * 1000)}] TJ`;
      }
      scan.runs.push({ source: src, opIndex, page, chars, baseline, angle, size, box, replacement, renderMode: t.mode });
    };

    src.ops.forEach((o, opIndex) => {
      const a = o.args;
      switch (o.op) {
        case "q": stack.push({ ctm: gs.ctm, text: { ...gs.text } }); break;
        case "Q": if (stack.length) gs = stack.pop()!; break;
        case "cm": if (a.length === 6) gs.ctm = mul(a.map(n) as M, gs.ctm); break;
        case "BT": tm = I; tlm = I; break;
        case "ET": break;
        case "Tf": {
          const name = a[0] instanceof Name ? a[0].name : "";
          const fd = res("Font", name);
          gs.text.font = fd ? loadFont(ctx, fd) : undefined; gs.text.size = n(a[1]);
          break;
        }
        case "Tc": gs.text.tc = n(a[0]); break;
        case "Tw": gs.text.tw = n(a[0]); break;
        case "Tz": gs.text.th = n(a[0]) / 100; break;
        case "TL": gs.text.tl = n(a[0]); break;
        case "Ts": gs.text.rise = n(a[0]); break;
        case "Tr": gs.text.mode = n(a[0]); break;
        case "Td": tlm = mul([1, 0, 0, 1, n(a[0]), n(a[1])], tlm); tm = tlm; break;
        case "TD": gs.text.tl = -n(a[1]); tlm = mul([1, 0, 0, 1, n(a[0]), n(a[1])], tlm); tm = tlm; break;
        case "Tm": if (a.length === 6) { tlm = a.map(n) as M; tm = tlm; } break;
        case "T*": tlm = mul([1, 0, 0, 1, 0, -gs.text.tl], tlm); tm = tlm; break;
        case "Tj": show(opIndex, [a[0]]); break;
        case "TJ": show(opIndex, Array.isArray(a[0]) ? a[0] : []); break;
        case "'": {
          tlm = mul([1, 0, 0, 1, 0, -gs.text.tl], tlm); tm = tlm;
          show(opIndex, [a[0]]);
          const r = scan.runs[scan.runs.length - 1]; if (r.replacement !== undefined) r.replacement = `T* ${r.replacement}`;
          break;
        }
        case "\"": {
          gs.text.tw = n(a[0]); gs.text.tc = n(a[1]);
          tlm = mul([1, 0, 0, 1, 0, -gs.text.tl], tlm); tm = tlm;
          show(opIndex, [a[2]]);
          const r = scan.runs[scan.runs.length - 1]; if (r.replacement !== undefined) r.replacement = `${fmt(n(a[0]))} Tw ${fmt(n(a[1]))} Tc T* ${r.replacement}`;
          break;
        }
        case "gs": {
          const ext = res("ExtGState", a[0] instanceof Name ? a[0].name : "");
          const f = get(ctx, ext, "Font");
          if (f && "asArray" in f) {
            const arr = (f as unknown as { asArray(): unknown[] }).asArray();
            const fd = dict(ctx, arr[0] as never);
            if (fd) { gs.text.font = loadFont(ctx, fd); gs.text.size = typeof (deref(ctx, arr[1] as never) as { asNumber?: () => number })?.asNumber === "function" ? (deref(ctx, arr[1] as never) as unknown as { asNumber(): number }).asNumber() : 0; }
          }
          break;
        }
        case "BI": scan.images++; break;
        case "Do": {
          const name = a[0] instanceof Name ? a[0].name : "";
          const { ref, stream } = resStream("XObject", name);
          if (!stream) break;
          const sub = nameOf(get(ctx, stream.dict, "Subtype"));
          if (sub === "Image") { scan.images++; break; }
          if (sub !== "Form") break;
          const matrix = (nums(ctx, stream.dict.get(PDFName.of("Matrix"))) ?? I) as M;
          const formRes = dict(ctx, stream.dict.get(PDFName.of("Resources"))) ?? resources;
          const key = ref ? `ref:${ref.toString()}` : `form:${page}:${src.key}:${opIndex}`;
          const child = this.source(key, streamBytes(stream), ref, stream);
          this.walk(child, formRes, mul(matrix, gs.ctm), page, scan, depth + 1, boxes);
          break;
        }
        case "scn": case "SCN": {
          const last = a[a.length - 1];
          if (!(last instanceof Name)) break;
          const { ref, stream } = resStream("Pattern", last.name);
          if (!stream || (stream.dict.get(PDFName.of("PatternType")) as { asNumber?: () => number })?.asNumber?.() !== 1) break;
          const key = ref ? `ref:${ref.toString()}` : `pattern:${page}:${src.key}:${opIndex}`;
          if (this.sources.has(key)) break;
          const child = this.source(key, streamBytes(stream), ref, stream);
          const matrix = (nums(ctx, stream.dict.get(PDFName.of("Matrix"))) ?? I) as M;
          this.walk(child, dict(ctx, stream.dict.get(PDFName.of("Resources"))), matrix, page, scan, depth + 1, false);
          break;
        }
      }
    });
  }

  /** Type 3 glyph procedures that show text would hide text inside glyphs: refuse instead of following them. */
  private checkProcs(font: FontInfo) {
    if (this.procChecked.has(font)) return;
    this.procChecked.add(font);
    for (const proc of font.charProcs ?? []) {
      let ops: Operation[];
      try { ops = parseContent(streamBytes(proc)); } catch { throw new Refusal("unsupported_pdf", 422); }
      if (ops.some(o => o.op === "Tj" || o.op === "TJ" || o.op === "'" || o.op === "\"")) throw new Refusal("unsupported_pdf", 422);
    }
  }
}
