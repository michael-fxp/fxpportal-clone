// Issue #88: photos, clips and links as thumbnail tiles, rendered as markup (no browser here; the preview dialog itself is checked with /fxp-qa).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MediaFace, MediaPreviewBody, MediaStrip, MediaThumbnail, mediaDuration, mediaProvider, youtubeId, youtubeThumbnail } from "../src/components/media-thumbnail";

const html = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node);
const UPLOAD = "/api/player/video/files/abc";

test("mediaProvider: YouTube and Drive by host, anything else other; a bad URL has no host", () => {
  assert.deepEqual(mediaProvider("https://www.youtube.com/watch?v=x"), { provider: "youtube", host: "youtube.com" });
  assert.deepEqual(mediaProvider("https://youtu.be/x"), { provider: "youtube", host: "youtu.be" });
  assert.deepEqual(mediaProvider("https://m.youtube.com/x"), { provider: "youtube", host: "m.youtube.com" });
  assert.deepEqual(mediaProvider("https://drive.google.com/file/d/1"), { provider: "drive", host: "drive.google.com" });
  assert.deepEqual(mediaProvider("https://app.veo.co/matches/1"), { provider: "other", host: "app.veo.co" });
  assert.deepEqual(mediaProvider("https://notyoutube.com/x"), { provider: "other", host: "notyoutube.com" });
  assert.deepEqual(mediaProvider("not a url"), { provider: "other", host: "" });
  assert.equal(mediaDuration(20), "0:20");
  assert.equal(mediaDuration(75.9), "1:15");
});

test("a photo is a square button tile with a lazy cover image and its label as alt text", () => {
  const markup = html(createElement(MediaThumbnail, { kind: "photo", url: `${UPLOAD}.jpg`, label: "Photo 1" }));
  assert.match(markup, /^<div class="ds-media ds-media--square ds-media--md"><button type="button" class="ds-media__tile" aria-label="Photo 1" data-media-kind="photo">/);
  assert.ok(markup.includes(`<img class="ds-media__image" src="${UPLOAD}.jpg" alt="Photo 1" loading="lazy" decoding="async"/>`));
  assert.ok(!markup.includes("ds-media__duration"), "a photo has no length");
});

test("an uploaded clip shows a frame from the file, a play icon, the length chip and the title under the tile", () => {
  const markup = html(createElement(MediaThumbnail, { kind: "clip", url: `${UPLOAD}.mp4`, label: "Clip 1", title: "Solo run", durationSeconds: 20 }, createElement("p", null, "0:05 - 0:10")));
  assert.ok(markup.includes('class="ds-media ds-media--wide ds-media--md"'));
  assert.ok(markup.includes('aria-label="Clip 1: Solo run"'));
  assert.match(markup, new RegExp(`<video class="ds-media__image" src="${UPLOAD}.mp4#t=0.5" preload="none"[^>]*aria-hidden="true"`), "read only once the tile is on screen (issue #820)");
  assert.ok(!/<video[^>]*controls/.test(markup), "the tile's video has no controls");
  assert.ok(markup.includes('class="ds-media__play"') && markup.includes('<span class="ds-media__duration">0:20</span>'));
  assert.ok(markup.includes('<span class="ds-media__title" title="Solo run">Solo run</span><p>0:05 - 0:10</p>'));
  assert.ok(!html(createElement(MediaThumbnail, { kind: "clip", url: `${UPLOAD}.mp4`, label: "Clip 1" })).includes("ds-media__duration"), "no chip without a length");
});

test("a clip that cannot load falls back to a neutral film tile", () => {
  const markup = html(createElement(MediaFace, { kind: "clip", url: `${UPLOAD}.mp4`, label: "Clip 1", broken: true }));
  assert.ok(markup.startsWith('<span class="ds-media__neutral" data-media-fallback="">') && !markup.includes("<video"));
});

test("a link is a neutral tile with the provider icon and host, never an external image or embed", () => {
  const youtube = html(createElement(MediaThumbnail, { kind: "link", url: "https://youtu.be/abc", label: "Clip 2", title: "Goal" }));
  assert.ok(youtube.includes('title="https://youtu.be/abc" data-media-kind="link"') && youtube.includes('<span class="ds-media__host">youtu.be</span>'));
  assert.ok(!youtube.includes("<img") && !youtube.includes("<video") && !youtube.includes("<iframe"));
  const icon = (url: string) => html(createElement(MediaFace, { kind: "link", url, label: "x" })).match(/<svg[\s\S]*<\/svg>/)?.[0] ?? "";
  assert.notEqual(icon("https://youtu.be/a"), icon("https://drive.google.com/a"), "YouTube and Drive have their own icons");
  assert.notEqual(icon("https://drive.google.com/a"), icon("https://veo.co/a"));
});

test("without a URL the tile is a static placeholder, not a button; the strip wraps its tiles in a named group", () => {
  const markup = html(createElement(MediaThumbnail, { kind: "clip", url: "", label: "Clip 1", size: "sm" }));
  assert.ok(markup.includes('class="ds-media ds-media--wide ds-media--sm"') && markup.includes('<span class="ds-media__tile" data-media-kind="clip">') && !markup.includes("<button"));
  assert.equal(html(createElement(MediaStrip, { label: "Photos and clips" }, "x")), '<div class="ds-media-strip" role="group" aria-label="Photos and clips">x</div>');
});

test("the preview shows the full photo, the clip with controls, or an Open link button in a new tab", () => {
  assert.ok(html(createElement(MediaPreviewBody, { kind: "photo", url: "/p.jpg", label: "Photo 1" })).includes('<img class="ds-media-preview__media" src="/p.jpg" alt="Photo 1"'));
  assert.match(html(createElement(MediaPreviewBody, { kind: "clip", url: "/c.mp4", label: "Clip 1" })), /<video class="ds-media-preview__media" src="\/c\.mp4" controls=""/);
  const link = html(createElement(MediaPreviewBody, { kind: "link", url: "https://drive.google.com/f", label: "Clip 1" }));
  assert.ok(link.includes("drive.google.com") && /<a class="[^"]+" href="https:\/\/drive\.google\.com\/f" target="_blank" rel="noopener noreferrer">Open link/.test(link) && !link.includes("<iframe"));
});

test("the tile styles use theme tokens, show a focus ring and wrap", () => {
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles/review.css"), "utf8");
  assert.match(css, /\.ds-media-strip\{display:flex;flex-wrap:wrap/);
  assert.match(css, /\.ds-media__tile\{[^}]*border:1px solid var\(--line\);border-radius:calc\(var\(--radius\) \/ 2\);background:var\(--surface-subtle\)/);
  assert.match(css, /button\.ds-media__tile:focus-visible\{outline:2px solid var\(--focus\)/);
});

test("youtubeId: watch, youtu.be, shorts, embed and live links; anything else is empty", () => {
  for (const url of ["https://www.youtube.com/watch?v=abcdefghijk", "https://youtu.be/abcdefghijk?t=3", "https://youtube.com/shorts/abcdefghijk", "https://m.youtube.com/embed/abcdefghijk", "https://www.youtube.com/live/abcdefghijk"]) assert.equal(youtubeId(url), "abcdefghijk", url);
  for (const url of ["https://www.youtube.com/watch?v=short", "https://evil.test/watch?v=abcdefghijk", "https://notyoutube.com/abcdefghijk", "not a url", ""]) assert.equal(youtubeId(url), "", url);
  assert.equal(youtubeThumbnail("https://youtu.be/abcdefghijk"), "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg");
  assert.equal(youtubeThumbnail("https://drive.google.com/file/d/x"), "");
});
