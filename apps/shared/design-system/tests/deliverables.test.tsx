// Issue #700 (Editor Task Modal): the Deliverables list, the media carousel, the file button and the modal section's heading-row aside. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DeliverableList, DeliverableRow } from "../src/components/deliverables";
import { FileButton } from "../src/components/file-button";
import { MediaCarousel } from "../src/components/media-carousel";
import { ModalActions, ModalSection } from "../src/components/modal";

const render = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node);

test("ModalSection plain with an aside: the heading and the aside share one row; without one the markup is unchanged", () => {
  const withAside = render(createElement(ModalSection, { variant: "plain", title: "Media", aside: "note" }, "x"));
  assert.match(withAside, /<div class="modal-section__head"><h3 class="modal-section__title">Media<\/h3><div class="modal-section__aside">note<\/div><\/div><div class="modal-section__body">x<\/div>/);
  assert.ok(!render(createElement(ModalSection, { variant: "plain", title: "Media" }, "x")).includes("modal-section__head"));
});

test("ModalActions puts the footer's buttons side by side", () => {
  assert.equal(render(createElement(ModalActions, null, "a")), '<div class="modal__actions">a</div>');
});

test("DeliverableList: the count in the heading, the note on its right, an optional intro above the rows, and the rows in a labelled list", () => {
  const html = render(createElement(DeliverableList, { title: "Deliverables (2/5 required)", note: "All 5 required for review", intro: createElement("p", null, "banner") }, createElement("li", null, "row")));
  assert.ok(html.includes("Deliverables (2/5 required)") && html.includes('<div class="modal-section__aside">All 5 required for review</div>'));
  assert.ok(html.indexOf("banner") > html.indexOf("modal-section__body") && html.indexOf("banner") < html.indexOf('<ul class="ds-deliverables"'), "intro sits between the heading and the rows");
  assert.match(html, /<ul class="ds-deliverables" aria-label="Deliverables \(2\/5 required\)"><li>row<\/li><\/ul>/);
});

test("DeliverableRow: name, short formats with the limit as a tooltip, status line, and the actions on the right", () => {
  const uploaded = render(createElement(DeliverableRow, { icon: "video-camera", name: "Final video", formats: ".mov / .mp4 or share link", formatsHint: "MP4 or MOV, up to 2 GB, or a share link", status: "uploaded", detail: "Zaire_Final video_Rev1.mp4", actions: createElement("button", null, "Replace") }));
  assert.ok(uploaded.includes("ds-deliverable--uploaded") && uploaded.includes('<span class="ds-deliverable__name">Final video</span>'));
  assert.ok(uploaded.includes('title="MP4 or MOV, up to 2 GB, or a share link">.mov / .mp4 or share link</span>'), "the limit is in the tooltip, not on the row");
  assert.ok(uploaded.includes('<span class="ds-deliverable__state">Uploaded</span>') && uploaded.includes("Zaire_Final video_Rev1.mp4"));
  assert.ok(uploaded.includes('<div class="ds-deliverable__actions"><button>Replace</button></div>'));
  const pending = render(createElement(DeliverableRow, { icon: "film", name: "IG Reel", status: "pending", hint: "A revised final video is needed" }));
  assert.ok(pending.includes("ds-deliverable--pending") && pending.includes(">Pending</span>") && pending.includes("A revised final video is needed"));
  assert.ok(!pending.includes("ds-deliverable__actions"), "no actions, no empty cell");
  const hintOnUploaded = render(createElement(DeliverableRow, { icon: "film", name: "IG Reel", status: "uploaded", hint: "only while pending" }));
  assert.ok(!hintOnUploaded.includes("only while pending"));
});

test("DeliverableRow statusLabel (issue #701): a file the player downloads says Ready, not Uploaded; without one the word follows the status", () => {
  const ready = render(createElement(DeliverableRow, { icon: "film", name: "Final video", status: "uploaded", statusLabel: "Ready", detail: "Zaire_Final video_Rev1.mp4" }));
  assert.ok(ready.includes('<span class="ds-deliverable__state">Ready</span>') && !ready.includes("Uploaded") && ready.includes("ds-deliverable--uploaded"));
  assert.ok(render(createElement(DeliverableRow, { icon: "film", name: "Final video", status: "uploaded" })).includes('<span class="ds-deliverable__state">Uploaded</span>'));
});

test("DeliverableRow uploading: a progress bar named for the item, and a refusal under the row as an alert", () => {
  const html = render(createElement(DeliverableRow, { icon: "film", name: "IG Reel", status: "uploading", progress: 40, error: "Choose an MP4 or MOV video." }));
  assert.ok(html.includes("ds-deliverable--uploading") && html.includes(">Uploading</span>"));
  assert.match(html, /role="progressbar"[^>]*aria-label="Uploading IG Reel"|aria-label="Uploading IG Reel"[^>]*role="progressbar"/);
  assert.ok(html.includes('<p class="ds-deliverable__error" role="alert">Choose an MP4 or MOV video.</p>'));
});

test("MediaCarousel: the title and the aside (extra actions, then Previous and Next) in the heading row, the tiles in one labelled scroll row; both arrows start off until the row is measured", () => {
  const html = render(createElement(MediaCarousel, { title: "Media (5 images · 3 videos)", label: "Photos and clips", actions: createElement("a", { href: "/x.zip" }, "Download all") }, createElement("div", null, "tile")));
  assert.ok(html.indexOf("Download all") < html.indexOf('aria-label="Previous media"') && html.indexOf('aria-label="Previous media"') < html.indexOf('aria-label="Next media"'), "Download all sits left of the arrows");
  assert.match(html, /<div class="ds-carousel" role="group" aria-roledescription="carousel" aria-label="Photos and clips"><div>tile<\/div><\/div>/);
  const noticed = render(createElement(MediaCarousel, { title: "Media", notice: createElement("p", null, "It failed") }, createElement("div", null, "tile")));
  assert.ok(noticed.indexOf('aria-label="Next media"') < noticed.indexOf("It failed") && noticed.indexOf("It failed") < noticed.indexOf("ds-carousel"), "an action's notice goes under the heading row (issue #759)");
  assert.equal([...html.matchAll(/aria-label="(?:Previous|Next) media"[^>]*disabled=""|disabled=""[^>]*aria-label="(?:Previous|Next) media"/g)].length, 2);
});

test("FileButton: a hidden file input with the item's accept list, and a visible button that opens it", () => {
  const html = render(createElement(FileButton, { accept: "image/png,.png", "aria-label": "Choose file for IG Thumbnail" }, "Choose file"));
  assert.match(html, /<input type="file" accept="image\/png,\.png" class="sr-only" tabindex="-1" aria-hidden="true"\/>/);
  assert.ok(html.includes('aria-label="Choose file for IG Thumbnail"') && html.includes("Choose file</button>"));
  assert.ok(render(createElement(FileButton, { accept: ".mp4", disabled: true }, "Replace")).includes("disabled"), "disabled reaches the input and the button");
});

test("the carousel and the deliverables have their styles: tiles of a fixed width in a scrolling row, rows in a bordered list, the aside beside the heading", () => {
  const css = readFileSync(new URL("../src/styles/task-panel.css", import.meta.url), "utf8");
  for (const rule of [".ds-carousel{", ".ds-carousel>.ds-media{", ".ds-deliverables{", ".ds-deliverable{", ".ds-deliverable__actions{", ".modal-section__head{", ".modal__actions{"]) assert.ok(css.includes(rule), rule);
  assert.match(css, /\.ds-carousel\{[^}]*overflow-x:auto/);
});
