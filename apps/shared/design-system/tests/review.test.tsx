// Markup checks for the review and approval components. Run with `pnpm test` in this package (uses the local tsx).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StatusBadge } from "../src/components/status-badge";
import { ReviewSections } from "../src/components/review-sections";
import { DecisionHistory, type DecisionItem } from "../src/components/decision-history";
import { FileViewerModal } from "../src/components/file-thumbnail";

test("StatusBadge carries the tone class and a decorative icon", () => {
  const html = renderToStaticMarkup(createElement(StatusBadge, { tone: "success", icon: "check-circle" }, "Approved"));
  assert.match(html, /^<span class="fxp-status fxp-status--success">/);
  assert.match(html, /aria-hidden="true"/);
  assert.ok(html.includes("Approved"));
});

test("StatusBadge defaults to the neutral tone and has no icon without one", () => {
  const html = renderToStaticMarkup(createElement(StatusBadge, null, "Draft"));
  assert.equal(html, '<span class="fxp-status fxp-status--neutral">Draft</span>');
});

test("ReviewSections shows emptyText for blank and undefined values and the value otherwise", () => {
  const html = renderToStaticMarkup(createElement(ReviewSections, {
    sections: [{ title: "Contact", rows: [
      { label: "Email", value: "jane@example.com" },
      { label: "Phone", value: "   " },
      { label: "Address", value: undefined },
    ] }],
  }));
  assert.ok(html.includes("jane@example.com"));
  assert.equal(html.split("Not given").length - 1, 2, "blank and undefined rows both show the default empty text");
  assert.match(html, /<dd class="is-empty">Not given<\/dd>/);
});

test("ReviewSections uses a custom emptyText", () => {
  const html = renderToStaticMarkup(createElement(ReviewSections, {
    sections: [{ title: "Club", rows: [{ label: "Years", value: "" }] }],
    emptyText: "Nothing added",
  }));
  assert.ok(html.includes("Nothing added"));
  assert.ok(!html.includes("Not given"));
});

test("ReviewSections escapes HTML in values and labels each section with its heading", () => {
  const html = renderToStaticMarkup(createElement(ReviewSections, {
    sections: [{ title: "Notes", rows: [{ label: "Bio", value: "<script>alert(1)</script>" }] }],
  }));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!html.includes("<script>"));
  const labelledBy = html.match(/aria-labelledby="([^"]+)"/)?.[1];
  assert.ok(labelledBy, "section has aria-labelledby");
  assert.ok(html.includes(`<h3 id="${labelledBy}">Notes</h3>`), "heading id matches aria-labelledby");
});

test("DecisionHistory renders items in the order given and shows their reasons", () => {
  const items: DecisionItem[] = [
    { id: "3", title: "Approved", meta: "Jane Smith · 22 Oct 2026, 10:15", tone: "success" },
    { id: "2", title: "Changes requested", meta: "Sam Lee · 21 Oct 2026, 16:40", tone: "warning", reason: "Upload a clearer photo.\nSecond line." },
    { id: "1", title: "Rejected", meta: "Sam Lee · 20 Oct 2026, 09:05", tone: "danger", reason: "Outside the age range." },
  ];
  const html = renderToStaticMarkup(createElement(DecisionHistory, { items }));
  const positions = ["Approved", "Changes requested", "Rejected"].map(title => html.indexOf(`<strong>${title}</strong>`));
  assert.ok(positions.every(position => position >= 0));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  assert.equal(html.split("<li").length - 1, 3);
  assert.ok(html.includes('class="decision-item decision-item--warning"'));
  assert.ok(html.includes("<blockquote class=\"decision-reason\">Upload a clearer photo.\nSecond line.</blockquote>"));
  assert.ok(html.includes("Jane Smith · 22 Oct 2026, 10:15"));
});

test("DecisionHistory shows emptyText for an empty list", () => {
  const html = renderToStaticMarkup(createElement(DecisionHistory, { items: [] }));
  assert.equal(html, '<p class="decision-empty">No decisions yet.</p>');
  const custom = renderToStaticMarkup(createElement(DecisionHistory, { items: [], emptyText: "Nothing to review" }));
  assert.ok(custom.includes("Nothing to review"));
});

test("FileViewerModal shows a PDF in a frame and any other file as an image, each named for assistive technology, with a link that opens it in a new tab", () => {
  const pdf = renderToStaticMarkup(createElement(FileViewerModal, { src: "/files/1", type: "application/pdf", label: "Receipt for Ada", title: "Payment receipt", description: "PDF receipt, 2 KB", onClose: () => {} }));
  assert.match(pdf, /<iframe class="ds-file-viewer" src="\/files\/1" title="Receipt for Ada">/);
  assert.ok(!pdf.includes("<img"));
  assert.match(pdf, /<a class="btn btn-secondary" href="\/files\/1" target="_blank" rel="noopener noreferrer">Open in new tab<\/a>/);
  assert.ok(pdf.includes("Payment receipt") && pdf.includes("PDF receipt, 2 KB"));
  const image = renderToStaticMarkup(createElement(FileViewerModal, { src: "/files/2", type: "image/png", label: "Receipt for Ada", onClose: () => {} }));
  assert.match(image, /<img class="ds-file-viewer" src="\/files\/2" alt="Receipt for Ada"\/>/);
  assert.ok(!image.includes("<iframe"));
});
