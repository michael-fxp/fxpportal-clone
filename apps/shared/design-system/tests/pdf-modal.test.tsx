// Plan 0104: the PDF modal's frame, zoom presets and page counter. pdf.js itself is browser only; the e2e specs cover the drawn pages.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PDF_ZOOM_OPTIONS, PdfModalFrame, absoluteLink, nextPdfZoom, pdfPageLabel, pdfZoomScale } from "../src/components/pdf-modal-frame";
import { Icon } from "../src/components/icons";

const frame = (state: "loading" | "ready" | "error", extra: Partial<Parameters<typeof PdfModalFrame>[0]> = {}) => createElement(PdfModalFrame, { title: "cv.pdf", state, page: 2, total: 3, zoom: "fit", fitScale: 1.1, onZoom: () => {}, onRetry: () => {}, onClose: () => {}, ...extra });

test("zoom options: Fit to width first, then 50% to 200%", () => {
  assert.deepEqual(PDF_ZOOM_OPTIONS.map(option => option.label), ["Fit to width", "50%", "75%", "100%", "125%", "150%", "200%"]);
  assert.equal(PDF_ZOOM_OPTIONS[0].value, "fit");
});

test("zoom in and out step through the presets, from fit they step from the fit scale, and stop at the ends", () => {
  assert.equal(nextPdfZoom(1, 1), 1.25);
  assert.equal(nextPdfZoom(1, -1), 0.75);
  assert.equal(nextPdfZoom(0.5, -1), null);
  assert.equal(nextPdfZoom(2, 1), null);
  assert.equal(nextPdfZoom("fit", 1, 1.1), 1.25);
  assert.equal(nextPdfZoom("fit", -1, 1.1), 1);
  assert.equal(nextPdfZoom("fit", -1, 1), 0.75, "fit at exactly 100% steps past it");
  assert.equal(pdfZoomScale("fit"), 1);
  assert.equal(pdfZoomScale(1.5, 0.8), 1.5);
});

test("page counter shows the page in view and the total, and nothing before load", () => {
  assert.equal(pdfPageLabel(2, 3), "Page 2 of 3");
  assert.equal(pdfPageLabel(9, 3), "Page 3 of 3");
  assert.equal(pdfPageLabel(1, 0), "");
});

test("zoom and refresh icons are in the design system map", () => {
  assert.match(renderToStaticMarkup(createElement(Icon, { name: "zoom-out" })), /<svg/);
  assert.match(renderToStaticMarkup(createElement(Icon, { name: "refresh" })), /<svg/);
});

test("ready frame: a 2xl PDF modal titled with the file name, zoom group with the dropdown on Fit to width, counter, and no footer links", () => {
  const html = renderToStaticMarkup(frame("ready"));
  assert.match(html, /role="dialog"[^>]*class="modal modal--2xl ds-pdf-modal"/);
  assert.match(html, /class="modal__title modal__title--truncate"[^>]*title="cv\.pdf"[^>]*>cv\.pdf<\/h2>/);
  // One toolbar row (change 2): title, then the zoom, then close, all in the header.
  assert.match(html, /class="modal__header"><div class="modal__heading">[\s\S]*<\/div><div class="modal__tools"><div class="ds-pdf-modal__zoom"[\s\S]*aria-label="Close"/);
  assert.match(html, /class="ds-pdf-modal__zoom" role="group" aria-label="Zoom"><button[^>]*aria-label="Zoom out"[\s\S]*fxp-dropdown ds-pdf-modal__zoom-select[\s\S]*aria-label="Zoom in"/);
  assert.match(html, /aria-label="Zoom level"/);
  assert.match(html, /class="fxp-dropdown__summary">Fit to width</);
  // The page counter sits at the bottom of the pages, after the scroll area, not in the toolbar.
  assert.match(html, /class="ds-pdf-modal__viewport"><div class="ds-pdf-modal__scroll">[\s\S]*<\/div><span class="ds-pdf-modal__counter" aria-live="polite">Page 2 of 3<\/span><\/div>/);
  assert.ok(!/modal__header[\s\S]*Page 2 of 3[\s\S]*modal__body/.test(html), "no counter in the header");
  assert.ok(!/Open in new tab|Download|modal__footer|download=/.test(html), "no Open in new tab, no Download, no footer");
  assert.ok(!html.includes("could not be shown") && !html.includes("Loading the PDF"));
});

test("a preset shows its percent in the dropdown", () => {
  assert.match(renderToStaticMarkup(frame("ready", { zoom: 1.5 })), /class="fxp-dropdown__summary">150%</);
});

test("loading frame shows a status and disables zoom; error frame shows the error and Try again, no new tab link", () => {
  const loading = renderToStaticMarkup(frame("loading", { total: 0 }));
  assert.match(loading, /role="status">Loading the PDF/);
  assert.match(loading, /aria-label="Zoom out" disabled=""/);
  const error = renderToStaticMarkup(frame("error", { total: 0 }));
  assert.match(error, /The PDF could not be shown/);
  assert.match(error, /class="ds-pdf-modal__viewport" hidden=""/);
  assert.match(loading, /class="ds-pdf-modal__counter" aria-live="polite" hidden="">/);
  assert.match(error, />Try again</);
  assert.ok(!error.includes("Open in new tab"));
});

test("zoom buttons stop at the ends of the presets", () => {
  assert.match(renderToStaticMarkup(frame("ready", { zoom: 2 })), /aria-label="Zoom in" disabled=""/);
  assert.match(renderToStaticMarkup(frame("ready", { zoom: 0.5 })), /aria-label="Zoom out" disabled=""/);
});

test("copy link: a button after zoom in only when a link is given; a path is copied as a full address", () => {
  const without = renderToStaticMarkup(frame("ready")), withLink = renderToStaticMarkup(frame("ready", { copyLink: "/cv/0001/c1/file" }));
  assert.doesNotMatch(without, /Copy link/);
  assert.match(withLink, /aria-label="Zoom in"[\s\S]*?<\/button><button type="button" class="ds-pdf-modal__tool" aria-label="Copy link"/);
  assert.equal(absoluteLink("/cv/0001/c1/file", "https://portal.example.test"), "https://portal.example.test/cv/0001/c1/file");
  assert.equal(absoluteLink("https://other.example.test/x.pdf", "https://portal.example.test"), "https://other.example.test/x.pdf");
});
