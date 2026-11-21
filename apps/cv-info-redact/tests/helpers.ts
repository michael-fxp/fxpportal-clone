import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getDocumentProxy } from "unpdf";
import worker from "../src/index";
import type { ContactValue } from "../src/contract";
import { VALUES } from "./fake-player";

export const fixture = async (name: string) => new Uint8Array(await readFile(resolve(import.meta.dirname, "../test/fixtures", name)));

export async function callRedact(file: Uint8Array, values: ContactValue[] = VALUES) {
  const body = new FormData();
  body.set("file", new File([file], "cv.pdf", { type: "application/pdf" }));
  body.set("values", JSON.stringify(values));
  return worker.fetch(new Request("https://cv-info-redact/redact", { method: "POST", body }));
}
export async function redacted(name: string, values: ContactValue[] = VALUES) {
  const res = await callRedact(await fixture(name), values);
  if (res.status !== 200) throw new Error(`${name}: ${res.status} ${await res.text()}`);
  return new Uint8Array(await res.arrayBuffer());
}

export type Item = { str: string; x: number; y: number; width: number };
/** Text items as pdf.js (an independent extractor) reads them, per page. */
export async function items(pdf: Uint8Array): Promise<Item[][]> {
  const doc = await getDocumentProxy(pdf.slice());
  const out: Item[][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    out.push((tc.items as { str: string; transform: number[]; width: number }[]).filter(i => "str" in i).map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], width: i.width })));
  }
  return out;
}
export const text = async (pdf: Uint8Array) => (await items(pdf)).flat().map(i => i.str).join("\n");
/** Text with every space removed, for "is this value anywhere" checks. */
export const squashed = async (pdf: Uint8Array) => (await text(pdf)).replace(/\s+/g, "").toLowerCase();

/** Renders every page the way the review modal does (pdf.js, white background, scale 2 capped at 2400 x 3400) and encodes JPEG q 0.85. */
export async function renderJpegs(pdf: Uint8Array): Promise<{ pages: Uint8Array[]; sizes: [number, number][] }> {
  const { renderPageAsImage } = await import("unpdf");
  const canvas = await import("@napi-rs/canvas");
  const doc = await getDocumentProxy(pdf.slice());
  const pages: Uint8Array[] = [], sizes: [number, number][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    sizes.push([vp.width, vp.height]);
    const scale = Math.min(2, 2400 / vp.width, 3400 / vp.height);
    const png = await renderPageAsImage(doc, p, { scale, canvasImport: () => import("@napi-rs/canvas") });
    const img = await canvas.loadImage(Buffer.from(png as unknown as ArrayBuffer));
    const c = canvas.createCanvas(img.width, img.height);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, img.width, img.height); ctx.drawImage(img, 0, 0);
    pages.push(new Uint8Array(c.encodeSync("jpeg", 85)));
  }
  return { pages, sizes };
}

export async function callAssemble(pages: Uint8Array[], sizes: unknown, types = pages.map(() => "image/jpeg")) {
  const body = new FormData();
  pages.forEach((p, i) => body.append("pages", new File([p], `p${i}.jpg`, { type: types[i] })));
  body.set("sizes", JSON.stringify(sizes));
  return worker.fetch(new Request("https://cv-info-redact/assemble", { method: "POST", body }));
}
