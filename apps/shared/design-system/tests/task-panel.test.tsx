// Editor Task Modal pieces (design system 0.38.0): DetailGrid, ColumnGrid, TaskStatusCard, UploadedFileCard, the MediaStrip grid, playable tiles and the end-aligned ModalFooter. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MediaStrip, MediaThumbnail } from "../src/components/media-thumbnail";
import { ModalFooter } from "../src/components/modal";
import { ColumnGrid, DetailGrid, TaskStatusCard, UploadedFileCard } from "../src/components/task-panel";

const html = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node);
const css = readFileSync(new URL("../src/styles/task-panel.css", import.meta.url), "utf8");

test("DetailGrid: a <dl> of label and value pairs, 3 columns by default; wide and note items span the row", () => {
  const markup = html(createElement(DetailGrid, { "aria-label": "Video details", items: [{ label: "Editor", value: "Dana" }, { label: "Timeline", value: "24-48 hours" }, { label: "Note", value: "Trim the intro", tone: "note" }] }));
  assert.equal(markup, '<dl class="ds-detail-grid ds-detail-grid--3" aria-label="Video details"><div class="ds-detail-grid__item"><dt>Editor</dt><dd>Dana</dd></div><div class="ds-detail-grid__item"><dt>Timeline</dt><dd>24-48 hours</dd></div><div class="ds-detail-grid__item ds-detail-grid__item--wide ds-detail-grid__item--note"><dt>Note</dt><dd>Trim the intro</dd></div></dl>');
  assert.ok(html(createElement(DetailGrid, { columns: 2, items: [{ label: "A", value: "1", wide: true }] })).includes('class="ds-detail-grid ds-detail-grid--2"><div class="ds-detail-grid__item ds-detail-grid__item--wide">'));
  assert.match(css, /\.ds-detail-grid--3\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
  assert.match(css, /\.ds-detail-grid__item--wide\{grid-column:1\/-1\}/);
});

test("ColumnGrid: equal columns that stack on phones; a group when named", () => {
  assert.equal(html(createElement(ColumnGrid, { "aria-label": "Deliverables" }, "a", "b")), '<div class="ds-column-grid ds-column-grid--2" role="group" aria-label="Deliverables">ab</div>');
  assert.equal(html(createElement(ColumnGrid, { columns: 3 }, "a")), '<div class="ds-column-grid ds-column-grid--3">a</div>');
  assert.match(css, /@media\(min-width:640px\)\{\.ds-column-grid--2\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
});

test("TaskStatusCard: a title, a muted line and a badge, announced as a status", () => {
  assert.equal(html(createElement(TaskStatusCard, { title: "Submitted for final check", description: "Waiting for staff approver review.", badge: "Final check" })),
    '<div class="ds-task-status" role="status"><div class="ds-task-status__text"><p class="ds-task-status__title">Submitted for final check</p><p class="ds-task-status__description">Waiting for staff approver review.</p></div><div class="ds-task-status__badge">Final check</div></div>');
  assert.ok(!html(createElement(TaskStatusCard, { title: "Done" })).includes("__badge"));
});

test("UploadedFileCard: the thumbnail, the name with its full text as a title, a muted line and a Remove button", () => {
  const markup = html(createElement(UploadedFileCard, { media: "thumb", name: "kofi-final.mp4", meta: "Video · Ready to submit", onRemove: () => undefined }));
  assert.ok(markup.startsWith('<div class="ds-file-card"><div class="ds-file-card__media">thumb</div><div class="ds-file-card__body"><p class="ds-file-card__name" title="kofi-final.mp4">kofi-final.mp4</p><p class="ds-file-card__meta">Video · Ready to submit</p>'));
  assert.match(markup, /<button[^>]*type="button"[^>]*>.*Remove<\/button><\/div><\/div>$/);
});

test("MediaStrip columns: an even grid of 16:9 tiles; without columns the wrapping row as before", () => {
  assert.equal(html(createElement(MediaStrip, { label: "Clips", columns: 4 }, "x")), '<div class="ds-media-strip ds-media-strip--grid ds-media-strip--4" role="group" aria-label="Clips">x</div>');
  assert.equal(html(createElement(MediaStrip, { label: "Clips" }, "x")), '<div class="ds-media-strip" role="group" aria-label="Clips">x</div>');
  assert.match(css, /\.ds-media-strip\.ds-media-strip--4\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}/);
  assert.match(css, /\.ds-media-strip--grid>\.ds-media--square \.ds-media__tile\{aspect-ratio:16\/9\}/);
});

test("MediaThumbnail playable: a link clip gets the play overlay and its length; an uploaded clip keeps its own single overlay; off by default", () => {
  const link = html(createElement(MediaThumbnail, { kind: "link", url: "https://example.test/c.mp4", label: "Clip 1", durationSeconds: 7, playable: true }));
  assert.ok(link.startsWith('<div class="ds-media ds-media--wide ds-media--md ds-media--playable">'));
  assert.equal(link.split('class="ds-media__play"').length - 1, 1);
  assert.ok(link.includes('class="ds-media__duration">0:07</span>'));
  const clip = html(createElement(MediaThumbnail, { kind: "clip", url: "/api/player/video/files/abc.mp4", label: "Clip 2", playable: true }));
  assert.equal(clip.split('class="ds-media__play"').length - 1, 1, "no second overlay");
  assert.ok(!html(createElement(MediaThumbnail, { kind: "link", url: "https://example.test/c.mp4", label: "Clip 3" })).includes("ds-media__play"));
});

test("ModalFooter align end: buttons keep their width on the right, a notice under them", () => {
  assert.equal(html(createElement(ModalFooter, { align: "end" }, "b")), '<div class="modal__footer modal__footer--end">b</div>');
  assert.equal(html(createElement(ModalFooter, null, "b")), '<div class="modal__footer">b</div>');
  assert.match(css, /\.modal__footer\.modal__footer--end\{flex-direction:column;align-items:flex-end/);
  // ds-allow-hardcode: the pattern below looks for hex colours; it is not one.
  const hexes = css.match(/#[0-9a-f]{3,6}\b/gi) ?? [];
  assert.deepEqual([...new Set(hexes)], ["#fff"], "semantic tokens only, apart from the light fallback and the play chip's white glyph (as the existing media styles)");
});
