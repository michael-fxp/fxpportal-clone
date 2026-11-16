// Plan 0104: the PDF modal's frame, zoom steps and page counter. pdf.js itself is browser only; the e2e specs cover the drawn pages.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PDF_ZOOM_STEPS, PdfModalFrame, nextPdfZoom, pdfPageLabel } from "../src/components/pdf-modal-frame";
import { Icon } from "../src/components/icons";

const frame = (state: "loading" | "ready" | "error", extra: Partial<Parameters<typeof PdfModalFrame>[0]> = {}) => createElement(PdfModalFrame, { title: "cv.pdf", src: "/api/cv/file", downloadName: "cv.pdf", state, page: 2, total: 3, zoom: 1, onZoom: () => {}, onClose: () => {}, ...extra });

test("zoom steps stay in range and start from fit width", () => {
  assert.equal(nextPdfZoom(1, 1), 1.25);
  assert.equal(nextPdfZoom(1, -1), 0.75);
  assert.equal(nextPdfZoom(PDF_ZOOM_STEPS[0], -1), PDF_ZOOM_STEPS[0]);
  assert.equal(nextPdfZoom(2, 1), 2);
  assert.equal(nextPdfZoom(0.9, 1), 1.25, "an unknown zoom steps from fit width");
});

test("page counter shows the page in view and the total, and nothing before load", () => {
  assert.equal(pdfPageLabel(2, 3), "Page 2 of 3");
  assert.equal(pdfPageLabel(9, 3), "Page 3 of 3");
  assert.equal(pdfPageLabel(1, 0), "");
});

test("zoom-out icon is in the design system map", () => {
  assert.match(renderToStaticMarkup(createElement(Icon, { name: "zoom-out" })), /<svg/);
});

test("ready frame: a 2xl PDF modal titled with the file name, zoom tools, counter, Open in new tab and Download", () => {
  const html = renderToStaticMarkup(frame("ready"));
  assert.match(html, /role="dialog"[^>]*class="modal modal--2xl ds-pdf-modal"/);
  assert.match(html, /class="modal__title"[^>]*>cv\.pdf<\/h2>/);
  assert.match(html, /aria-label="Zoom out"/);
  assert.match(html, /aria-label="Zoom in"/);
  assert.match(html, />100%</);
  assert.match(html, />Page 2 of 3</);
  assert.match(html, /href="\/api\/cv\/file" target="_blank" rel="noopener noreferrer">Open in new tab/);
  assert.match(html, /href="\/api\/cv\/file" download="cv\.pdf">/);
  assert.ok(!html.includes("could not be shown") && !html.includes("Loading the PDF"));
});

test("loading frame shows a status and disables zoom; error frame shows the error and keeps Open in new tab", () => {
  const loading = renderToStaticMarkup(frame("loading", { total: 0 }));
  assert.match(loading, /role="status">Loading the PDF/);
  assert.match(loading, /aria-label="Zoom out" disabled=""/);
  const error = renderToStaticMarkup(frame("error", { total: 0 }));
  assert.match(error, /The PDF could not be shown/);
  assert.match(error, /class="ds-pdf-modal__scroll" hidden=""/);
  assert.match(error, />Open in new tab/);
});

test("zoom buttons stop at the ends of the steps", () => {
  assert.match(renderToStaticMarkup(frame("ready", { zoom: 2 })), /aria-label="Zoom in" disabled=""/);
  assert.match(renderToStaticMarkup(frame("ready", { zoom: 0.5 })), /aria-label="Zoom out" disabled=""/);
});
