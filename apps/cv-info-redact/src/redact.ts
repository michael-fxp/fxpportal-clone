import { EncryptedPDFError, PDFDocument, PDFName, type PDFObject } from "pdf-lib";
import { MAX_PAGES, Refusal, type ContactValue } from "./contract";
import { Scanner, type PageScan, type Run, type Source } from "./extract";
import { buildLines } from "./lines";
import { match } from "./match";

export type Redacted = { pdf: Uint8Array; count: number; sizes: [number, number][] };

const enc = new TextEncoder();
const fmt = (n: number) => Number(n.toFixed(2)).toString();

async function load(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    if (doc.isEncrypted) throw new Refusal("unsupported_pdf", 422);
    return doc;
  } catch (e) {
    if (e instanceof Refusal) throw e;
    if (e instanceof EncryptedPDFError) throw new Refusal("unsupported_pdf", 422);
    throw new Refusal("invalid_pdf", 422);
  }
}

type Found = { scans: PageScan[]; runs: Run[]; hits: Set<Run> };

function find(doc: PDFDocument, values: ContactValue[]): Found & { scanner: Scanner } {
  const scanner = new Scanner(doc.context);
  const scans = doc.getPages().map((p, i) => scanner.scanPage(p, i));
  const runs = scans.flatMap(s => s.runs);
  const lines = buildLines(runs);
  const ranges = match(lines, values);
  const hits = new Set<Run>();
  ranges.forEach((rs, i) => { for (const [s, e] of rs) for (let k = s; k < e; k++) { const r = lines[i].owners[k]; if (r) hits.add(r); } });
  return { scanner, scans, runs, hits };
}

/** Text the page shows, for the no_text_layer rule. */
const pageText = (scan: PageScan) => scan.runs.map(r => r.chars.map(c => c.ch).join("")).join("").replace(/\s+/g, "");

export async function redact(bytes: Uint8Array, values: ContactValue[]): Promise<Redacted> {
  const doc = await load(bytes);
  const pages = doc.getPages();
  if (pages.length > MAX_PAGES) throw new Refusal("too_large", 413);
  if (!pages.length) throw new Refusal("invalid_pdf", 422);

  // Form fields become page content first (then they are matched like any text); annotations (links, comments, widgets) are dropped.
  if (doc.catalog.has(PDFName.of("AcroForm"))) {
    try { doc.getForm().flatten(); } catch { throw new Refusal("unsupported_pdf", 422); }
    doc.catalog.delete(PDFName.of("AcroForm"));
  }
  for (const p of pages) p.node.delete(PDFName.of("Annots"));

  const { scanner, scans, hits } = find(doc, values);
  if (scans[0].textOps === 0 || (scans[0].images > 0 && !pageText(scans[0]))) throw new Refusal("no_text_layer", 422);
  if (scans.some(s => s.unmapped > 0)) throw new Refusal("no_text_layer", 422);

  // One edit per operation (a Form drawn twice is edited once); every removed operation gets a box where it was drawn.
  const edits = new Map<Source, Map<number, string>>();
  const boxes = new Map<number, string[]>();
  for (const r of hits) {
    if (r.renderMode >= 4 || r.replacement === undefined) throw new Refusal("unsupported_pdf", 422);
    const m = edits.get(r.source) ?? edits.set(r.source, new Map()).get(r.source)!;
    m.set(r.opIndex, r.replacement);
    if (r.box) { const [x0, y0, x1, y1] = r.box; (boxes.get(r.page) ?? boxes.set(r.page, []).get(r.page)!).push(`${fmt(x0)} ${fmt(y0)} ${fmt(x1 - x0)} ${fmt(y1 - y0)} re`); }
  }
  const count = [...edits.values()].reduce((n, m) => n + m.size, 0);

  const ctx = doc.context;
  for (const [source, m] of edits) {
    if (source.key.startsWith("page:")) continue;
    if (!source.ref || !source.stream) throw new Refusal("unsupported_pdf", 422);
    const entries: Record<string, PDFObject> = {};
    for (const [k, v] of source.stream.dict.entries()) { const key = k.decodeText(); if (key !== "Length" && key !== "Filter" && key !== "DecodeParms") entries[key] = v; }
    ctx.assign(source.ref, ctx.flateStream(edited(source, m), entries));
  }
  pages.forEach((page, i) => {
    const source = [...edits.keys()].find(s => s.key === `page:${i}`);
    const pageBoxes = boxes.get(i);
    if (!source && !pageBoxes) return;
    const body = source ? edited(source, edits.get(source)!) : scanner.sources.get(`page:${i}`)!.bytes;
    const tail = pageBoxes ? `\nq 0 0 0 rg 0 0 0 RG ${pageBoxes.join(" ")} f Q\n` : "\n";
    const out = concat([enc.encode("q\n"), body, enc.encode("\nQ"), enc.encode(tail)]);
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(out)));
  });

  const sizes = pages.map(p => {
    const box = p.getCropBox(), rot = ((p.getRotation().angle % 360) + 360) % 360;
    return (rot === 90 || rot === 270 ? [box.height, box.width] : [box.width, box.height]) as [number, number];
  });
  const pdf = await doc.save();

  // Re-check: the output is read again from its bytes and matched the same way; any hit means a partial redaction, which is never returned.
  try {
    const again = find(await load(pdf), values);
    if (again.hits.size) throw new Refusal("redaction_incomplete", 500);
  } catch (e) {
    if (e instanceof Refusal && e.code === "redaction_incomplete") throw e;
    throw new Refusal("redaction_incomplete", 500);
  }
  return { pdf, count, sizes };
}

function edited(source: Source, m: Map<number, string>): Uint8Array {
  const parts: Uint8Array[] = [];
  let at = 0;
  for (const idx of [...m.keys()].sort((a, b) => a - b)) {
    const op = source.ops[idx];
    parts.push(source.bytes.subarray(at, op.start), enc.encode(` ${m.get(idx)} `));
    at = op.end;
  }
  parts.push(source.bytes.subarray(at));
  return concat(parts);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
