// Markup checks for the review and approval components. Run with `pnpm test` in this package (uses the local tsx).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StatusBadge } from "../src/components/status-badge";
import { ReviewSections } from "../src/components/review-sections";
import { DecisionHistory, type DecisionItem } from "../src/components/decision-history";
import { FileViewerModal } from "../src/components/file-thumbnail";
import { Divider } from "../src/components/surfaces";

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

test("ReviewSections: the flat variant adds its modifier class and the default markup keeps the boxes (plan 0088)", () => {
  const sections = [{ title: "Contact", rows: [{ label: "Email", value: "jane@example.com" }] }, { title: "Club", rows: [{ label: "Years", value: "3" }] }];
  const flat = renderToStaticMarkup(createElement(ReviewSections, { sections, variant: "flat" }));
  assert.match(flat, /^<div class="review-sections review-sections--flat"><section class="review-section"/);
  assert.equal(flat.split('<section class="review-section"').length - 1, 2, "the sections themselves are unchanged");
  for (const boxed of [renderToStaticMarkup(createElement(ReviewSections, { sections })), renderToStaticMarkup(createElement(ReviewSections, { sections, variant: "boxed" }))]) {
    assert.match(boxed, /^<div class="review-sections"><section class="review-section"/);
    assert.doesNotMatch(boxed, /--flat/);
  }
});

test("DecisionHistory: the flat variant adds its modifier class and keeps each item's tone; the default is unchanged (plan 0088)", () => {
  const items: DecisionItem[] = [{ id: "2", title: "Approved", meta: "Jane", tone: "success" }, { id: "1", title: "Rejected", meta: "Sam", tone: "danger" }];
  const flat = renderToStaticMarkup(createElement(DecisionHistory, { items, variant: "flat" }));
  assert.match(flat, /^<ol class="decision-history decision-history--flat">/);
  assert.ok(flat.includes('class="decision-item decision-item--success"') && flat.includes('class="decision-item decision-item--danger"'));
  assert.match(renderToStaticMarkup(createElement(DecisionHistory, { items })), /^<ol class="decision-history"><li/);
  assert.equal(renderToStaticMarkup(createElement(DecisionHistory, { items: [], variant: "flat" })), '<p class="decision-empty">No decisions yet.</p>');
});

test("Divider is one solid hr, the shared line (UI refresh) (plan 0088)", () => {
  assert.equal(renderToStaticMarkup(createElement(Divider)), '<hr class="ds-divider ds-divider--solid"/>');
});

test("the flat styles: no box on a flat section or item, one solid line between them, no left accent (issue #220); the boxed rules are untouched (plan 0088)", () => {
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles/review.css"), "utf8");
  assert.match(css, /\.review-section\{[^}]*border:1px solid var\(--line\);border-radius:14px\}/, "boxed sections keep their box");
  assert.match(css, /\.decision-item\{[^}]*border:1px solid var\(--line\);border-radius:12px\}/, "boxed items keep their box");
  assert.match(css, /\.review-sections--flat>\.review-section\{[^}]*border:0;border-radius:0\}/);
  assert.match(css, /\.review-sections--flat>\.review-section\+\.review-section\{border-top:var\(--ds-rule\)\}/);
  assert.match(css, /\.decision-history--flat>\.decision-item\{[^}]*border:0;border-radius:0\}/);
  assert.doesNotMatch(css, /border-left/, "no left accent on decision items (issue #220)");
  assert.match(css, /\.decision-history--flat>\.decision-item\+\.decision-item::before\{[^}]*border-top:var\(--ds-rule\)\}/);
  assert.match(css, /\.ds-divider\{[^}]*border-top:var\(--ds-rule\)\}/);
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
