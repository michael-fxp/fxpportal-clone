// InlineVideo and OpportunityGuide (portal issue #825). A file that cannot be loaded leaves no empty player. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Window } from "happy-dom";
import { act, createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const window = new Window({ url: "https://portal.test/" });
Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import("react-dom/client");
const { InlineVideo, OpportunityGuide, PressToPlayVideo } = await import("../src/components/opportunity-guide");

const checks = [{ label: "Level", text: "You play at the minimum level or higher." }];

test("the guide offers the video only with a source, and holds no video element or address before the press", () => {
  assert.doesNotMatch(renderToStaticMarkup(h(OpportunityGuide, { title: "Check", checks })), /Play video/);
  const html = renderToStaticMarkup(h(OpportunityGuide, { title: "Check", checks, videoSrc: "/a.mp4", videoLabel: "How to" }));
  assert.match(html, /<button[^>]*aria-label="Play video: How to"[^>]*>.*Play video<\/button>/); assert.doesNotMatch(html, /<video|a\.mp4/);
});

test("the press shows the video, plays it in the same click, and a file that cannot be played leaves a line in its place", async () => {
  const host = window.document.createElement("div"), root = createRoot(host as never), played: string[] = [];
  window.document.body.append(host);
  Object.assign(window.HTMLVideoElement.prototype, { play(this: { src: string }) { played.push(this.src); return Promise.resolve(); } });
  await act(async () => root.render(h(PressToPlayVideo, { src: "https://media.example.test/a.mp4", label: "How to", failed: "It could not be played." })));
  assert.equal(host.querySelector("video"), null);
  host.querySelector("button")!.click();
  assert.deepEqual(played, ["https://media.example.test/a.mp4"], "before the click has returned");
  const video = host.querySelector("video")!;
  Object.defineProperties(video, { error: { value: { code: 4 } }, readyState: { value: 0 } });
  await act(async () => { video.dispatchEvent(new window.Event("error")); });
  assert.equal(host.querySelector("video"), null); assert.equal(host.textContent, "It could not be played.");
  await act(async () => root.unmount()); host.remove();
});

test("onLoaded tells of a video with a picture; one without a picture gives way to the fallback", async () => {
  for (const [width, text, loaded] of [[640, "", 1], [0, "No video", 0]] as const) {
    const host = window.document.createElement("div"), root = createRoot(host as never); let count = 0;
    await act(async () => root.render(h(InlineVideo, { src: "/a.mp4", label: "How to", fallback: "No video", onLoaded: () => { count++; } })));
    const video = host.querySelector("video")!; Object.defineProperty(video, "videoWidth", { value: width });
    await act(async () => { video.dispatchEvent(new window.Event("loadedmetadata")); });
    assert.equal(count, loaded); assert.equal(host.textContent, text);
    await act(async () => root.unmount());
  }
});

test("a file that cannot be loaded gives way to the fallback, another source gets its own try, and a break after loading keeps the player", async () => {
  const host = window.document.createElement("div"), root = createRoot(host as never);
  const show = (src: string) => act(async () => root.render(h(InlineVideo, { src, label: "How to", fallback: h("p", null, "No video") })));
  const fail = (readyState: number) => act(async () => {
    const video = host.querySelector("video")!;
    Object.defineProperties(video, { error: { value: { code: 4 }, configurable: true }, readyState: { value: readyState, configurable: true } });
    video.dispatchEvent(new window.Event("error"));
  });
  await show("/broken.mp4"); assert.ok(host.querySelector("video"));
  await fail(0);
  assert.equal(host.querySelector("video"), null); assert.equal(host.textContent, "No video");
  await show("/good.mp4"); assert.ok(host.querySelector("video"));
  await fail(3); assert.ok(host.querySelector("video"), "it had loaded");
  await act(async () => root.unmount());
});

test("the styles use theme tokens only and are imported", () => {
  const css = readFileSync(new URL("../src/styles/opportunity-guide.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(/i);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/opportunity-guide\.css";/);
});
