import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act, createElement as h } from "react";

/* Issue #825, risk review 1: Settings saves a link only once the preview of that exact link has loaded. The card runs in a DOM (happy-dom), which loads no media: the test gives the video its events. */
const window = new Window({ url: "https://portal.test/settings" });
// React decides at load whether the browser has `input` events: the document must exist before react-dom is imported.
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, HTMLInputElement: window.HTMLInputElement, Node: window.Node, Element: window.Element, MutationObserver: window.MutationObserver, getComputedStyle: window.getComputedStyle.bind(window), requestAnimationFrame: window.requestAnimationFrame.bind(window), cancelAnimationFrame: window.cancelAnimationFrame.bind(window), IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
const { createRoot } = await import("react-dom/client");
const { SectionCards } = await import("@fxp/design-system");
const { OpportunityVideoCard } = await import("../src/components/opportunity-video-card");
const WORKING = "https://media.example.test/working.mp4", OTHER = "https://media.example.test/other.mp4";

const realFetch = globalThis.fetch, sent: string[] = [];
globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
  const { url } = JSON.parse(String(init.body)) as { url: string }; sent.push(url);
  return Response.json({ video: { url: url || null, since: null, byName: null } });
}) as typeof fetch;
after(() => { globalThis.fetch = realFetch; });

test("a link whose preview failed, or has not loaded yet, cannot be saved over the working one; a loaded one and an empty one can", async () => {
  const host = window.document.createElement("div"); window.document.body.append(host);
  const root = createRoot(host as never);
  await act(async () => root.render(h(SectionCards, { value: ["video"], onValueChange: () => undefined, children: h(OpportunityVideoCard, { initial: { url: WORKING, since: null, byName: null }, sectionValue: "video" }) })));
  const save = () => [...host.querySelectorAll("button")].find(button => button.textContent === "Save video link")!;
  const type = (value: string) => act(async () => {
    const input = host.querySelector("input")!;
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  const media = (event: string, props: Record<string, unknown>) => act(async () => {
    const video = host.querySelector("video")!;
    for (const [name, value] of Object.entries(props)) Object.defineProperty(video, name, { value, configurable: true });
    video.dispatchEvent(new window.Event(event));
  });
  const click = () => act(async () => { save().click(); });

  await type("/verify825-missing.webm");
  assert.equal(save().disabled, true, "still loading");
  await media("error", { error: { code: 4 }, readyState: 0 });
  assert.equal(save().disabled, true); assert.match(host.textContent, /The video did not load, so this link cannot be saved/);
  await click(); assert.deepEqual(sent, [], "nothing was sent");

  await type(OTHER); await media("loadedmetadata", { videoWidth: 640 });
  assert.equal(save().disabled, false);
  await type(`${OTHER}?v=2.mp4`); assert.equal(save().disabled, true, "another link needs its own preview");
  await type(OTHER); await media("loadedmetadata", { videoWidth: 640 });
  await click(); assert.deepEqual(sent, [OTHER]); assert.match(host.textContent, /Video link saved/);

  await type(""); assert.equal(save().disabled, false);
  await click(); assert.deepEqual(sent, [OTHER, ""]); assert.match(host.textContent, /Video link removed/);
  await act(async () => root.unmount());
});
