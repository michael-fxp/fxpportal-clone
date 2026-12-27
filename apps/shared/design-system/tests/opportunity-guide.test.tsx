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
const { InlineVideo, OpportunityGuide } = await import("../src/components/opportunity-guide");

const checks = [{ label: "Level", text: "You play at the minimum level or higher." }];

test("the video shows only with a source, and nothing plays by itself", () => {
  assert.doesNotMatch(renderToStaticMarkup(h(OpportunityGuide, { title: "Check", checks })), /<video/);
  const html = renderToStaticMarkup(h(OpportunityGuide, { title: "Check", checks, videoSrc: "/a.mp4", videoLabel: "How to" }));
  assert.match(html, /<video[^>]*src="\/a\.mp4"[^>]*aria-label="How to"[^>]*controls=""/); assert.doesNotMatch(html, /autoplay/i);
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
