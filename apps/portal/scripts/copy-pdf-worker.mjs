// Plan 0104: copies the pdf.js worker of the installed pdfjs-dist (through react-pdf in the design system) to public/pdfjs/, with its version in the file name.
// The PDF modal asks for /pdfjs/pdf.worker.<version>.min.mjs, so the worker always matches the pdf.js API in the page. Runs on install, dev and build; public/pdfjs is not committed.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const portal = join(dirname(fileURLToPath(import.meta.url)), "..");
const fromDesignSystem = createRequire(join(portal, "../shared/design-system/package.json"));
const fromReactPdf = createRequire(fromDesignSystem.resolve("react-pdf"));
const pdfjs = dirname(fromReactPdf.resolve("pdfjs-dist/package.json"));
const { version } = JSON.parse(readFileSync(join(pdfjs, "package.json"), "utf8"));
const target = join(portal, "public/pdfjs");
mkdirSync(target, { recursive: true });
for (const name of readdirSync(target)) if (name.startsWith("pdf.worker.") && name !== `pdf.worker.${version}.min.mjs`) rmSync(join(target, name));
copyFileSync(join(pdfjs, "build/pdf.worker.min.mjs"), join(target, `pdf.worker.${version}.min.mjs`));
console.log(`pdf.js worker ${version} copied to public/pdfjs/`);
