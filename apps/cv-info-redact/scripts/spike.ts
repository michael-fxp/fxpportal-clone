/**
 * Plan 0113 step 1: local spike against `pnpm dev` (wrangler dev on SPIKE_URL, default http://localhost:8787). Times /redact on every fixture and /assemble of 20 rendered
 * pages, and counts refusals. Local wall time in workerd is a stand-in for CPU time (no I/O happens inside the Worker). Optional: pass a folder of real CVs as the first
 * argument (they stay local and are never committed); only counts and codes are printed, never names or text.
 */
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { VALUES } from "../tests/fake-player";
import { renderJpegs } from "../tests/helpers";

const URL_BASE = process.env.SPIKE_URL ?? "http://localhost:8787";
const RUNS = 10;
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(0.95 * xs.length) - 1)];

async function redact(bytes: Uint8Array) {
  const body = new FormData();
  body.set("file", new File([bytes], "cv.pdf")); body.set("values", JSON.stringify(VALUES));
  const t = performance.now();
  const res = await fetch(`${URL_BASE}/redact`, { method: "POST", body });
  const out = new Uint8Array(await res.arrayBuffer());
  return { ms: performance.now() - t, status: res.status, out, code: res.status === 200 ? "ok" : (JSON.parse(new TextDecoder().decode(out)) as { error: string }).error };
}

const dir = resolve(import.meta.dirname, "../test/fixtures");
const counts: Record<string, number> = {};
for (const name of (await readdir(dir)).filter(f => f.endsWith(".pdf"))) {
  const bytes = new Uint8Array(await readFile(resolve(dir, name)));
  const times: number[] = [];
  let code = "";
  for (let k = 0; k < RUNS; k++) { const r = await redact(bytes); times.push(r.ms); code = r.code; }
  counts[code] = (counts[code] ?? 0) + 1;
  console.log(`${name.padEnd(22)} ${code.padEnd(20)} p95 ${p95(times).toFixed(0)} ms`);
}
console.log("fixture codes", counts);

const ten = await redact(new Uint8Array(await readFile(resolve(dir, "ten-pages.pdf"))));
const { pages, sizes } = await renderJpegs(ten.out);
const twenty = [...pages, ...pages], twentySizes = [...sizes, ...sizes];
const times: number[] = [];
let size = 0;
for (let k = 0; k < 5; k++) {
  const body = new FormData();
  twenty.forEach((p, i) => body.append("pages", new File([p], `${i}.jpg`)));
  body.set("sizes", JSON.stringify(twentySizes));
  const t = performance.now();
  const res = await fetch(`${URL_BASE}/assemble`, { method: "POST", body });
  size = (await res.arrayBuffer()).byteLength;
  times.push(performance.now() - t);
  if (res.status !== 200) throw new Error(`assemble ${res.status}`);
}
console.log(`assemble 20 pages: p95 ${p95(times).toFixed(0)} ms, ${(twenty.reduce((n, p) => n + p.length, 0) / 1e6).toFixed(2)} MB in, ${(size / 1e6).toFixed(2)} MB out`);

const real = process.argv[2];
if (real) {
  const codes: Record<string, number> = {};
  const all: number[] = [];
  for (const f of (await readdir(real)).filter(x => x.toLowerCase().endsWith(".pdf"))) {
    const r = await redact(new Uint8Array(await readFile(resolve(real, f))));
    codes[r.code] = (codes[r.code] ?? 0) + 1; all.push(r.ms);
  }
  console.log("real CVs", codes, all.length ? `p95 ${p95(all).toFixed(0)} ms` : "");
}
