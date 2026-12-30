// Markup checks for FileSlot, FootageRow and ReadinessList. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FileSlot, FootageRow, FootageSection, FootageLength, FootageSummaryRow, FootageThumbnail, FormField, PrepPanel, ReadinessList, ReviewCard } from "../src";
import type { FileSlotState } from "../src";

const noop = () => {};
const slot = (state: FileSlotState, extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(FileSlot, {
  label: "Photo 1", state, accept: "image/jpeg", typeLabel: "JPG image", maxBytes: 1024, hint: "JPG, up to 1 MB", onFile: noop, onReject: noop, onRemove: noop,
  link: { active: false, value: "", onToggle: noop, onChange: noop }, ...extra,
}));

test("FileSlot empty: the drop box, its rule, Choose file named for the item, and or paste a link", () => {
  const html = slot({ kind: "empty" });
  assert.match(html, /<div class="ds-file-slot">/);
  assert.match(html, /Click or drag a file<\/p><p class="ds-file-slot__hint">JPG, up to 1 MB<\/p>/);
  assert.match(html, /aria-label="Choose file for photo 1"[^>]*>[^]*Choose file/, "the accessible name starts with the visible text (WCAG 2.5.3)");
  assert.match(html, />or paste a link<\/button>/);
  assert.match(html, /<input[^>]*type="file"[^>]*accept="image\/jpeg"[^>]*class="sr-only" tabindex="-1" aria-hidden="true"/);
});

test("FileSlot errors sit under the slot and describe Choose file; link mode is a labelled URL field with the way back", () => {
  const html = slot({ kind: "empty" }, { error: "Add photo 1." });
  assert.match(html, /class="ds-file-slot is-error"/);
  const id = html.match(/<p id="([^"]+)" class="field-error">Add photo 1\.<\/p>/)?.[1];
  assert.ok(id && html.includes(`aria-describedby="${id}"`));
  const link = slot({ kind: "empty" }, { link: { active: true, value: "https://x.test/p.jpg", onToggle: noop, onChange: noop } });
  assert.match(link, /<label class="ds-file-slot__label" for="([^"]+)-link">Photo 1 link<\/label><input id="\1-link"[^>]*type="url"/);
  assert.match(link, /value="https:\/\/x.test\/p.jpg"/);
  assert.match(link, />Upload a file instead<\/button>/);
});

test("FileSlot uploading, done and failed: progress as a progressbar, the done tick and remove, the reason and Choose another file", () => {
  const up = slot({ kind: "uploading", name: "p.jpg", size: 2_400_000, progress: 40 });
  assert.match(up, /role="progressbar" aria-label="Uploading photo 1" aria-valuemin="0" aria-valuemax="100" aria-valuenow="40"/);
  assert.match(up, />2\.3 MB</);
  assert.match(up, /role="status">Uploading photo 1\.</);
  assert.match(slot({ kind: "empty" }), /<span class="sr-only" role="status"><\/span>/, "the live region is there before anything happens, so the change is announced");
  const done = slot({ kind: "done", name: "p.jpg", size: 2048, preview: createElement("img", { alt: "" }), detail: "0:08" });
  assert.match(done, /ds-file-slot__done/);
  assert.match(done, /aria-label="Remove photo 1"/);
  assert.match(done, /role="status">Photo 1 uploaded\.</);
  assert.match(done, /<span>2 KB<\/span><span>0:08<\/span>/);
  const failed = slot({ kind: "error", name: "p.jpg", problem: "Too large." });
  assert.match(failed, /class="ds-file-slot__problem" role="alert">Too large\.</);
  assert.match(failed, /aria-label="Choose another file for photo 1"[^>]*>[^]*Choose another file</);
  const refusedAfterFailure = slot({ kind: "error", name: "p.jpg", problem: "Too large." }, { refusal: "Choose one JPG image at a time." });
  assert.match(refusedAfterFailure, /class="field-error">Choose one JPG image at a time\.<\/p>/, "a file refused after a failed upload still says why");
  assert.match(up, /aria-label="Cancel upload of photo 1"/);
  assert.match(slot({ kind: "empty" }, { error: "Add photo 1.", flagged: true }), /data-problem="true"[^>]*>[^]*Choose file/, "a slot that blocks sending marks its Choose file for focus");
  assert.doesNotMatch(slot({ kind: "done", name: "p.jpg" }, { refusal: "Choose one JPG image at a time." }), /data-problem/, "a refusal alone never draws focus to the remove button");
  assert.match(slot({ kind: "empty" }, { refusal: "Choose a valid JPG image." }), /class="field-error">Choose a valid JPG image\.[^]*role="status">Choose a valid JPG image\.</, "a refusal shows under the box and is announced");
  assert.match(slot({ kind: "empty" }, { error: "Add photo 1." }), /role="status"><\/span>/, "a send-time error is read when focus reaches it, not announced from every box at once");
});

test("FileSlot onFiles: only the empty box takes several files, and its words say so", () => {
  const html = slot({ kind: "empty" }, { onFiles: noop });
  assert.match(html, /<input type="file" [^>]*multiple=""/);
  assert.match(html, /Click or drag files<\/p>[^]*aria-label="Choose files for photo 1"[^>]*>[^]*Choose files</);
  assert.doesNotMatch(slot({ kind: "empty" }), /multiple/);
  assert.doesNotMatch(slot({ kind: "error", name: "p.jpg", problem: "x" }, { onFiles: noop }), /multiple/, "a replacement is one file");
});

test("FootageSummaryRow: one line with its number, its name, how it stands, Edit and Remove", () => {
  const row = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(FootageSummaryRow, { title: "Clip 12", name: "a.mp4", note: "0:10 · Uploaded", state: "done", onEdit: noop, onRemove: noop, ...extra }));
  assert.match(row(), /<div class="ds-footage-row ds-footage-row--summary" role="group" aria-labelledby="([^"]+)">[^]*<h4 id="\1" class="ds-footage-row__title" tabindex="-1">Clip 12<\/h4>[^]*>a\.mp4<\/p>[^]*>0:10 · Uploaded<\/p>/);
  assert.match(row(), /aria-label="Edit clip 12"[^]*aria-label="Remove clip 12"/);
  assert.match(row({ state: "needed", note: "Add timestamps" }), /class="ds-footage-row__note is-needed">Add timestamps</);
  assert.doesNotMatch(row({ onRemove: undefined }), /Remove/);
});

test("FootageRow: a labelled group with its heading, Optional, a remove button, then the slot and the fields", () => {
  const html = renderToStaticMarkup(createElement(FootageRow, { title: "Photo 3", optional: true, onRemove: noop, slot: createElement("i", null, "slot") }, createElement("b", null, "fields")));
  assert.match(html, /<div class="ds-footage-row" role="group" aria-labelledby="([^"]+)"><div class="ds-footage-row__head"><h4 id="\1" class="ds-footage-row__title" tabindex="-1">Photo 3<span class="ds-footage-row__tag">Optional<\/span><\/h4>/);
  assert.match(html, />Remove photo 3<\/button>/);
  assert.ok(html.indexOf("slot") < html.indexOf("fields"));
  const slotOnly = renderToStaticMarkup(createElement(FootageRow, { title: "Photo 1", slot: "s" }));
  assert.match(slotOnly, /ds-footage-row__body--slot-only/);
  assert.doesNotMatch(slotOnly, /Remove|Optional/);
});

test("FootageSection: the heading names the section, the count beside it, the intro, then the add button only while there is room", () => {
  const html = renderToStaticMarkup(createElement(FootageSection, { title: "Clips", count: "1 added · up to 10", intro: "Forgot a clip?", addLabel: "Add another clip", onAdd: noop }, "rows"));
  assert.match(html, /<section class="ds-footage-section" aria-labelledby="([^"]+)"><div class="ds-footage-section__head"><h3 id="\1" class="ds-footage-section__title" tabindex="-1">Clips<\/h3><span class="ds-footage-section__count">1 added · up to 10<\/span><\/div><p class="ds-footage-section__intro">Forgot a clip\?<\/p><div class="ds-footage-section__rows">rows<\/div><button/);
  assert.match(html, />Add another clip<\/button><\/section>$/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(FootageSection, { title: "Clips", addLabel: "Add", onAdd: undefined })), /<button/);
});

test("FormField announce={false}: the error shows without a live alert, for forms that move focus to the first problem", () => {
  const quiet = renderToStaticMarkup(createElement(FormField, { label: "Title", error: "Add a title.", announce: false }, createElement("input")));
  assert.match(quiet, /<p id="[^"]+" class="field-error">Add a title\.<\/p>/);
  assert.match(renderToStaticMarkup(createElement(FormField, { label: "Title", error: "Add a title." }, createElement("input"))), /class="field-error" role="alert">/, "the default is unchanged");
});

test("ReadinessList: open and done items for screen readers too, and one live summary", () => {
  const html = renderToStaticMarkup(createElement(ReadinessList, { items: [{ id: "a", label: "2 photos added", done: true }, { id: "b", label: "Clip 1 needs a title", done: false }] }));
  assert.match(html, /<div class="ds-readiness"><p class="ds-readiness__title">Before you send<\/p>/);
  assert.match(html, /is-done[^]*2 photos added<span class="sr-only">, done<\/span>/);
  assert.match(html, /Clip 1 needs a title<span class="sr-only">, still needed<\/span>/);
  assert.match(html, /<p class="ds-readiness__summary" role="status">1 thing left<\/p>/);
  const ready = renderToStaticMarkup(createElement(ReadinessList, { items: [{ id: "a", label: "x", done: true }] }));
  assert.match(ready, /class="ds-readiness is-ready"[^]*role="status">Ready to send</);
});

test("an invalid field keeps its red border in the light form, the dark theme and a modal", () => {
  const css = (name: string) => readFileSync(new URL(`../src/styles/${name}.css`, import.meta.url), "utf8");
  assert.match(css("onboarding"), /\.wizard-field :is\(input,select,textarea\)\[aria-invalid=true\]\{border-color:var\(--error\)\}/);
  assert.match(css("theme"), /\[data-theme=dark\] \.wizard-field :is\(input,select,textarea\)\[aria-invalid=true\]\{border-color:var\(--error\)\}/);
  const modal = css("modal"), base = modal.indexOf(".modal :is(.wizard-field input"), invalid = modal.indexOf(".modal .wizard-field :is(input,select,textarea)[aria-invalid=true]{border-color:var(--error)}");
  assert.ok(base > -1 && invalid > base, "the modal's invalid rule comes after its field colour, so it wins");
});

test("the footage styles use theme tokens only and stack the row under 640px", () => {
  const css = readFileSync(new URL("../src/styles/footage.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  assert.match(css, /@media\(max-width:640px\)\{\.ds-footage-row__body/);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/footage\.css";/);
});

test("FileSlot: every filled state shows one 16:9 frame; the upload's bar runs inside it, a link's preview sits above its field", () => {
  const up = slot({ kind: "uploading", name: "c.mp4", size: 2048, progress: 40, preview: createElement("i", null, "still") });
  assert.match(up, /<div class="ds-file-slot__frame"><i>still<\/i><div class="ds-file-slot__bar" role="progressbar"/);
  assert.match(up, /<span>2 KB<\/span><span>40%<\/span>/);
  assert.match(slot({ kind: "done", name: "p.jpg" }), /<div class="ds-file-slot__frame"><span class="ds-file-slot__blank" aria-hidden="true">/, "no preview: the same frame with an icon");
  assert.match(slot({ kind: "error", name: "p.jpg", problem: "x" }, {}), /ds-file-slot__frame"><span class="ds-file-slot__blank"/);
  const link = slot({ kind: "empty" }, { link: { active: true, value: "https://youtu.be/abcdefghijk", onToggle: noop, onChange: noop, preview: createElement("i", null, "yt") } });
  assert.ok(link.indexOf('<div class="ds-file-slot__frame"><i>yt</i></div>') < link.indexOf("ds-file-slot__label"));
});

test("FootageThumbnail: a photo is cover-cropped; a link shows YouTube's still or the provider and host; nothing fetched for other links", () => {
  const thumb = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(FootageThumbnail, props as never));
  assert.match(thumb({ kind: "photo", src: "/api/files/footage/p" }), /<span class="ds-thumb" data-kind="photo"><img class="ds-thumb__image" src="\/api\/files\/footage\/p" alt=""/);
  assert.match(thumb({ kind: "photo" }), /data-thumb-fallback=""[^]*No preview/);
  const youtube = thumb({ kind: "link", src: "https://www.youtube.com/watch?v=abcdefghijk" });
  assert.match(youtube, /src="https:\/\/i\.ytimg\.com\/vi\/abcdefghijk\/hqdefault\.jpg"[^>]*referrerPolicy="no-referrer"|referrerPolicy="no-referrer"[^>]*src="https:\/\/i\.ytimg/i);
  assert.match(youtube, /ds-thumb__play/);
  const drive = thumb({ kind: "link", src: "https://drive.google.com/file/d/x/view" });
  assert.match(drive, /<span class="ds-thumb ds-thumb--link" data-kind="link"><svg[^]*<span class="ds-thumb__note">drive\.google\.com<\/span>/);
  assert.doesNotMatch(drive, /<img/);
  const clip = thumb({ kind: "clip", src: "/api/files/footage/c", durationSeconds: 75 });
  assert.match(clip, /ds-thumb__wait[^]*<span class="ds-thumb__length">1:15<\/span>/, "before its frame is read: a placeholder and the length");
});

test("PrepPanel: a titled panel, its items with an icon each, and a Hide button that controls the list", () => {
  const html = renderToStaticMarkup(createElement(PrepPanel, { storageKey: "k", items: [{ id: "a", icon: "camera", title: "2 photos", text: "JPG" }] }));
  assert.match(html, /<section class="ds-prep" aria-labelledby="([^"]+)-title"><div class="ds-prep__head">[^]*<h3 id="\1-title" class="ds-prep__title">Before you start<\/h3>/);
  assert.match(html, /aria-expanded="true" aria-controls="([^"]+)-body"[^]*<div id="\1-body" class="ds-prep__body">/);
  assert.match(html, /<strong>2 photos<\/strong><span>JPG<\/span>/);
});

test("PrepPanel pinned: the list is shown with no Hide button", () => {
  const html = renderToStaticMarkup(createElement(PrepPanel, { storageKey: "k", pinned: true, items: [{ id: "a", icon: "camera", title: "2 photos", text: "JPG" }] }));
  assert.doesNotMatch(html, /<button/);
  assert.match(html, /class="ds-prep__body"><ul/);
});

test("ReviewCard with media: the picture beside the rows; Edit carries its own name", () => {
  const html = renderToStaticMarkup(createElement(ReviewCard, { title: "Clip 1", rows: [["Title", "Goal"], ["Timestamps", ""]], emptyText: "Not added", media: createElement("i", null, "m"), onEdit: noop, editLabel: "Edit clip 1" }));
  assert.match(html, /<article class="review-card review-card--media">/);
  assert.match(html, /<div class="review-card__body"><div class="review-card__media"><i>m<\/i><\/div><dl>/);
  assert.match(html, /aria-label="Edit clip 1"/);
  assert.match(html, /<dd>Not added<\/dd>/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ReviewCard, { title: "Photos", rows: [], media: "x" })), /<dl>/);
});

test("FootageThumbnail with a label: the still is a button that opens it; without a URL there is nothing to open", () => {
  const html = renderToStaticMarkup(createElement(FootageThumbnail, { kind: "photo", src: "/api/files/footage/p", label: "Photo 2" }));
  assert.match(html, /<button type="button" class="ds-thumb-button" aria-label="Open photo 2"><span class="ds-thumb" data-kind="photo"><img/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(FootageThumbnail, { kind: "photo", label: "Photo 2" })), /<button/);
});

test("FootageLength: one line for a length that is read; a problem has Try again, which a form can move focus to", () => {
  const line = (state: "reading" | "read" | "failed", disabled = false) => renderToStaticMarkup(createElement(FootageLength, { label: "Clip 2", state, disabled, onRetry: noop }, "Length 1:20"));
  assert.match(line("read"), /class="ds-footage-length is-read"><p class="ds-footage-length__text" role="status">.*Length 1:20/); assert.ok(!line("read").includes("<button") && !line("reading").includes("<button"));
  assert.match(line("failed"), /<button[^>]*data-problem="true"[^>]*aria-label="Try again to read the length of clip 2"[^>]*>.*Try again/);
  assert.match(line("failed", true), /<button[^>]*disabled=""/);
});
