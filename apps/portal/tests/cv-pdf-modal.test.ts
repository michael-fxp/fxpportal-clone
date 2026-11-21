// Plan 0104: the CV PDF modal. The self-hosted pdf.js worker matches the pdf.js API, the viewer loads in the browser only, and the link rule for Approve.
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pdfModalLinkProps } from "../src/lib/cv-opened";

const fromReactPdf = createRequire(createRequire(join(process.cwd(), "../shared/design-system/package.json")).resolve("react-pdf"));
const pdfjs = dirname(fromReactPdf.resolve("pdfjs-dist/package.json"));
const { version } = JSON.parse(readFileSync(join(pdfjs, "package.json"), "utf8")) as { version: string };
const embedded = (file: string) => [...readFileSync(file, "utf8").matchAll(/"(\d+\.\d+\.\d+)"/g)].map(match => match[1]).filter(found => found === version).length;

test("the self-hosted worker is the installed pdfjs-dist worker, named with the version of the pdf.js API react-pdf uses", () => {
  execFileSync(process.execPath, ["scripts/copy-pdf-worker.mjs"], { stdio: "ignore" });
  const worker = `public/pdfjs/pdf.worker.${version}.min.mjs`;
  assert.ok(existsSync(worker), worker);
  assert.deepEqual(readFileSync(worker), readFileSync(join(pdfjs, "build/pdf.worker.min.mjs")), "byte for byte the installed worker");
  assert.ok(embedded(worker) > 0, "the worker carries its version");
  assert.ok(embedded(join(pdfjs, "build/pdf.min.mjs")) > 0, "the API has the same version");
  const reactPdf = JSON.parse(readFileSync(fromReactPdf.resolve("react-pdf/package.json"), "utf8")) as { dependencies: Record<string, string> };
  assert.equal(reactPdf.dependencies["pdfjs-dist"], version, "react-pdf pins this pdfjs-dist");
});

test("the viewer asks for /pdfjs/pdf.worker.<pdf.js version>.min.mjs, sets no CMap, font or wasm URL, and loads in the browser only", async () => {
  const viewer = await readFile("../shared/design-system/src/components/pdf-modal.tsx", "utf8");
  assert.match(viewer, /`\$\{base\}\/pdf\.worker\.\$\{pdfjs\.version\}\.min\.mjs`/);
  assert.match(viewer, /base = "\/pdfjs"/);
  assert.doesNotMatch(viewer, /cMapUrl:|standardFontDataUrl:|wasmUrl:|iccUrl:|https?:\/\//, "pdf.js fetches nothing but the PDF");
  const wrapper = await readFile("src/components/cv-pdf-modal.tsx", "utf8");
  assert.match(wrapper, /dynamic\(\(\) => import\("@fxp\/design-system\/pdf"\)[^)]*\)[^,]*, \{ ssr: false \}\)/);
  const main = await readFile("../shared/design-system/src/components/index.ts", "utf8");
  assert.doesNotMatch(main, /"\.\/pdf-modal"/, "the main entry never pulls in react-pdf");
  for (const file of ["src/components/cv-card.tsx", "src/components/cv-review-detail.tsx"]) assert.doesNotMatch(await readFile(file, "utf8"), /react-pdf|design-system\/pdf/, file);
  assert.match(await readFile("../../.gitignore", "utf8"), /\/apps\/portal\/public\/pdfjs\//, "the copied worker is not committed");
});

test("plan 0113: every viewer file asks for the self-hosted worker only, and the partner viewer and review modal load @fxp/design-system/pdf in the browser only", async () => {
  for (const file of ["../shared/design-system/src/components/pdf-modal.tsx", "../shared/design-system/src/components/pdf-modal-frame.tsx", "../shared/design-system/src/components/pdf-thumbnail.tsx", "src/components/cv-partner-review.tsx", "src/components/cv-partner-copy.tsx"]) {
    assert.doesNotMatch(await readFile(file, "utf8"), /cMapUrl:|standardFontDataUrl:|wasmUrl:|iccUrl:|https?:\/\//, file);
  }
  const wrapper = await readFile("src/components/cv-pdf-modal.tsx", "utf8");
  assert.match(wrapper, /CvPdfViewer = dynamic\(\(\) => import\("@fxp\/design-system\/pdf"\)\.then\(module => module\.PdfViewer\), \{ ssr: false \}\)/);
  assert.match(await readFile("src/components/cv-partner-viewer.tsx", "utf8"), /CvPdfViewer/);
  assert.doesNotMatch(await readFile("src/app/cv/[version]/[id]/page.tsx", "utf8"), /design-system\/pdf|react-pdf/, "the partner page renders on the server without pdf.js");
  const copy = await readFile("src/components/cv-partner-copy.tsx", "utf8");
  assert.match(copy, /dynamic\(\(\) => import\("\.\/cv-partner-review"\)[^)]*\)[^,]*, \{ ssr: false \}\)/, "the review modal loads in the browser only");
  assert.match(copy, /await import\("@fxp\/design-system\/pdf"\)/, "Prepare loads pdf.js on the click");
  assert.doesNotMatch(copy, /^import .*design-system\/pdf/m);
});

test("a plain click opens the modal and does not unlock; a modifier click or middle click opens a new tab and unlocks; a right click does nothing", () => {
  let opened = 0, newTab = 0, prevented = 0;
  const props = pdfModalLinkProps(() => { opened += 1; }, () => { newTab += 1; });
  const click = (extra: Partial<{ button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => props.onClick({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, preventDefault: () => { prevented += 1; }, ...extra });
  click();
  assert.deepEqual([opened, newTab, prevented], [1, 0, 1]);
  click({ metaKey: true }); click({ ctrlKey: true }); props.onAuxClick({ button: 1 }); props.onAuxClick({ button: 2 });
  assert.deepEqual([opened, newTab, prevented], [1, 3, 1]);
  assert.equal(props.target, "_blank"); assert.equal(props["aria-haspopup"], "dialog");
});
