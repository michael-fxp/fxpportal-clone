import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { YoutubeNext } from "../src/lib/shortlist";
import { YOUTUBE_ERROR, settleRemainingQuestion, youtubeFieldState } from "../src/lib/shortlist";
import { SHORTLIST_CARD } from "../src/lib/shortlist-form";
import { youtubeFiles } from "../src/lib/video-deliverables";
import type { PlayerVideo, PlayerVideoCardData } from "../src/lib/video";

/*
 * Issue #701: the YouTube step under "You approved this video". The player downloads the final video and the YouTube Cover, follows the how-to, pastes the link and presses
 * "I've uploaded it", which stays off until the box holds the link of a YouTube video. Saved, the step shows Uploaded with the link and Edit link, and what follows by payment:
 * the settle date for a balance, the Shortlist form's card for paid in full (issue #702: it opens /player/shortlist). Made-up players and links; the server's answers are canned.
 */
const window = new Window({ url: "https://portal.test/player/home" });
const calls: { url: string; method: string; body: unknown }[] = [];
let answer: (body: { url?: unknown }) => Response = () => new Response("unset", { status: 500 });
// React decides at load whether the browser has `input` events: the document must exist before react-dom is imported.
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
// Radix reads the DOM classes and a few functions from the global scope: copy what Node does not have.
for (const name of Object.getOwnPropertyNames(window)) {
  const value = (window as unknown as Record<string, unknown>)[name];
  if (name in globalThis || typeof value !== "function") continue;
  if (/^[A-Z]/.test(name) || ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(name)) Object.assign(globalThis, { [name]: /^[A-Z]/.test(name) ? value : (value as (...args: unknown[]) => unknown).bind(window) });
}
Object.assign(globalThis, { Event: window.Event, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter,
  fetch: async (url: string, init: RequestInit) => { const body = JSON.parse(String(init.body)) as { url?: unknown }; calls.push({ url, method: String(init.method), body }); return answer(body); } });
const { createRoot } = await import("react-dom/client");
const { renderToStaticMarkup } = await import("react-dom/server");
const { YoutubeStep } = await import("../src/components/youtube-step");
const { PlayerVideoDetail } = await import("../src/components/player-video-board");

const FILES = [
  { item: "final" as const, url: "/api/player/video/files/0123456789abcdef0123456789abcdef.mp4", fileName: "Made Up_Final video_Rev1.mp4" },
  { item: "yt_cover" as const, url: "/api/player/video/files/fedcba9876543210fedcba9876543210.jpg", fileName: "Made Up_YouTube Cover_Rev1.jpg" },
];
const LINK = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const router = { refresh: () => undefined } as never;

async function mount(props: Partial<React.ComponentProps<typeof YoutubeStep>> = {}) {
  calls.length = 0;
  const changed = { count: 0 };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const element = (extra: Partial<React.ComponentProps<typeof YoutubeStep>> = {}) => React.createElement(AppRouterContext.Provider, { value: router },
    React.createElement(YoutubeStep, { files: FILES, url: "", onChanged: () => { changed.count += 1; }, ...props, ...extra }));
  await act(async () => root.render(element()));
  const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(entry => entry.textContent?.trim() === label);
  const box = () => container.querySelector<HTMLInputElement>("input[type=url]")!;
  const type = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(box(), value);
    box().dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  return { container, changed, button, box, type, text: () => container.textContent ?? "", press: (label: string) => act(async () => { button(label)!.click(); }), rerender: (extra: Partial<React.ComponentProps<typeof YoutubeStep>>) => act(async () => root.render(element(extra))), unmount: () => act(async () => { root.unmount(); container.remove(); }) };
}

test("the field: blank is off without a message; a YouTube video link is on; any other text is off with the message", () => {
  assert.equal(youtubeFieldState(""), "blank");
  assert.equal(youtubeFieldState("   "), "blank");
  for (const link of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/shorts/dQw4w9WgXcQ", "https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=9s"]) assert.equal(youtubeFieldState(link), "valid", link);
  for (const text of ["hello", "youtube.com/watch?v=dQw4w9WgXcQ", "https://vimeo.com/123456789", "https://www.youtube.com/channel/UCabcdefghijklmnopqrstu", "https://www.youtube.com/watch", "https://youtu.be/short", "http://youtu.be/dQw4w9WgXcQ"]) assert.equal(youtubeFieldState(text), "invalid", text);
});

test("the files for YouTube are the final video then the YouTube Cover; a video approved before the five items has only its final link", () => {
  const all = [{ item: "ig_thumbnail" as const, url: "/t", fileName: "t.png" }, { item: "yt_cover" as const, url: "/y", fileName: "y.jpg" }, { item: "final" as const, url: "/f", fileName: "f.mp4" }, { item: "ig_reel" as const, url: "/r", fileName: "" }];
  assert.deepEqual(youtubeFiles(all, "/ignored").map(file => file.item), ["final", "yt_cover"]);
  assert.deepEqual(youtubeFiles(undefined, "/api/player/video/files/old.mp4"), [{ item: "final", url: "/api/player/video/files/old.mp4", fileName: "" }]);
  assert.deepEqual(youtubeFiles([], ""), []);
});

test("the question after the link names the amount left, and falls back to the plain question without one", () => {
  assert.equal(settleRemainingQuestion(80000), "When can you settle the remaining €800?");
  assert.equal(settleRemainingQuestion(125050), "When can you settle the remaining €1,250.50?");
  assert.equal(settleRemainingQuestion(80000, "USD"), "When can you settle the remaining $800.00?", "an old-flow plan in USD asks in dollars");
  assert.equal(settleRemainingQuestion(80000, ""), settleRemainingQuestion(null), "no currency known: the plain question");
  assert.equal(settleRemainingQuestion(null), "When will you settle your balance?");
  assert.equal(settleRemainingQuestion(0), "When will you settle your balance?");
});

test("before the link: the two files with Download, the how-to in order, and the button off until the box holds a YouTube video link", async () => {
  const step = await mount();
  try {
    const text = step.text();
    for (const line of ["Upload your video to YouTube", "Download your files", "Final video", "YouTube Cover", "Upload the video to your YouTube channel", "Use the YouTube Cover as its thumbnail", "Set the visibility to Public or Unlisted", "Paste the link and confirm"]) assert.ok(text.includes(line), line);
    assert.ok(!text.includes("Uploaded") && !text.includes("Edit link"), "not uploaded yet");
    assert.ok(text.indexOf("Download your files") < text.indexOf("Upload the video to your YouTube channel") && text.indexOf("Set the visibility") < text.indexOf("Paste the link"), "in order");
    const downloads = [...step.container.querySelectorAll("a[download]")].map(link => link.getAttribute("href"));
    assert.deepEqual(downloads, ["/api/player/video/files/0123456789abcdef0123456789abcdef.mp4?download=1", "/api/player/video/files/fedcba9876543210fedcba9876543210.jpg?download=1"]);
    const confirm = step.button("I've uploaded it")!;
    assert.equal(confirm.disabled, true, "no link yet");
    assert.ok(!step.text().includes(YOUTUBE_ERROR), "a blank box shows no message");
    await step.type("https://vimeo.com/123456789");
    assert.equal(step.button("I've uploaded it")!.disabled, true, "another site");
    assert.ok(step.text().includes(YOUTUBE_ERROR), "with the message");
    await step.type("my video");
    assert.equal(step.button("I've uploaded it")!.disabled, true);
    for (const link of ["https://youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/shorts/dQw4w9WgXcQ", LINK]) {
      await step.type(link);
      assert.equal(step.button("I've uploaded it")!.disabled, false, link);
      assert.ok(!step.text().includes(YOUTUBE_ERROR), "no message for a good link");
    }
    assert.deepEqual(calls, [], "nothing is sent until the button is pressed");
  } finally { await step.unmount(); }
});

test("a video approved before the YouTube Cover existed: the step says so only for what it has", async () => {
  const step = await mount({ files: [FILES[0]] });
  try {
    assert.ok(step.text().includes("Final video") && !step.text().includes("YouTube Cover") && step.text().includes("Choose a thumbnail for it"));
  } finally { await step.unmount(); }
});

test("pressing I've uploaded it saves the link through the YouTube route, then shows Uploaded with the link and Edit link, and reloads the card", async () => {
  answer = body => Response.json({ url: LINK, echoed: body.url });
  const step = await mount();
  try {
    await step.type("https://youtu.be/dQw4w9WgXcQ?si=abc");
    await step.press("I've uploaded it");
    assert.deepEqual(calls, [{ url: "/api/player/video/youtube", method: "PUT", body: { url: "https://youtu.be/dQw4w9WgXcQ?si=abc" } }]);
    const text = step.text();
    assert.ok(text.includes("Uploaded") && text.includes(LINK) && text.includes("Edit link"));
    assert.ok(!text.includes("Download your files") && !text.includes("I've uploaded it"), "the how-to is done");
    assert.equal(step.container.querySelector(`a[href="${LINK}"]`)?.getAttribute("target"), "_blank");
    assert.equal(step.changed.count, 1, "the card reloads, which is where what follows comes from");
  } finally { await step.unmount(); }
});

test("a link the server refuses stays on the step with its message", async () => {
  answer = () => Response.json({ error: YOUTUBE_ERROR }, { status: 400 });
  const step = await mount();
  try {
    await step.type(LINK);
    await step.press("I've uploaded it");
    assert.ok(step.text().includes(YOUTUBE_ERROR) && !step.text().includes("Edit link"));
    assert.equal(step.changed.count, 0);
    assert.equal(step.button("I've uploaded it")!.disabled, false, "the player can try again");
  } finally { await step.unmount(); }
});

test("Edit link opens the box with the saved link; Cancel keeps it; a new link replaces it", async () => {
  const other = "https://www.youtube.com/watch?v=aaaaaaaaaaa";
  answer = () => Response.json({ url: other });
  const step = await mount({ url: LINK });
  try {
    assert.ok(step.text().includes("Uploaded") && step.text().includes("Edit link") && !step.container.querySelector("input"));
    await step.press("Edit link");
    assert.equal(step.box().value, LINK);
    assert.equal(step.button("I've uploaded it")!.disabled, false);
    await step.press("Cancel");
    assert.ok(step.text().includes(LINK) && !step.container.querySelector("input"), "back to Uploaded, nothing sent");
    assert.deepEqual(calls, []);
    await step.press("Edit link");
    await step.press("I've uploaded it");
    assert.deepEqual(calls, [], "the same link again changes nothing on the server");
    await step.press("Edit link");
    await step.type("https://youtu.be/aaaaaaaaaaa");
    await step.press("I've uploaded it");
    assert.equal(calls.length, 1);
    assert.ok(step.text().includes(other));
  } finally { await step.unmount(); }
});

test("after the link: paid in full gets the Shortlist form's card; a balance gets the settle-date question with the amount left", async () => {
  const shortlist = await mount({ url: LINK, next: { kind: "shortlist", form: null } });
  try {
    assert.ok(shortlist.text().includes(SHORTLIST_CARD.title) && shortlist.text().includes(SHORTLIST_CARD.line));
    assert.equal(shortlist.container.querySelector(`a[href="/player/shortlist"]`)?.textContent, SHORTLIST_CARD.action, "its button opens the form");
    assert.ok(!shortlist.text().includes("settle"), "no settle date question");
  } finally { await shortlist.unmount(); }
  const card = { submissionId: "s-1", agreedOn: null, settleOn: null, canSet: true, min: "2026-12-23", max: "2027-12-22" };
  const settle = await mount({ url: LINK, next: { kind: "settle", owingMinor: 80000, currency: "EUR", card } });
  try {
    assert.ok(settle.text().includes("When can you settle the remaining €800?") && !settle.text().includes(SHORTLIST_CARD.title));
    assert.ok(settle.text().indexOf("Uploaded") < settle.text().indexOf("When can you settle"), "it follows the link");
  } finally { await settle.unmount(); }
  const agreed = await mount({ url: LINK, next: { kind: "settle", owingMinor: 80000, currency: "EUR", card: { ...card, canSet: false, agreedOn: "2027-01-15" } } });
  try {
    assert.ok(agreed.text().includes("€800 remaining") && agreed.text().includes("Agreed due date") && !agreed.text().includes("When can you settle"), "an agreed date is shown with the amount left, not asked");
  } finally { await agreed.unmount(); }
  const none = await mount({ url: LINK });
  try { assert.ok(!none.text().includes(SHORTLIST_CARD.title) && !none.text().includes("settle"), "no price on record or unpaid: nothing follows"); } finally { await none.unmount(); }
});

/* ---------- Where the step sits on the card ---------- */

const DONE_VIDEO: PlayerVideo = { status: "done", onScreenLabel: "Header goal", clipNote: "", missingFilesNote: null, revisionsLeft: 3, photos: [], clips: [], finalUrl: FILES[0].url, deliverables: FILES, revisions: [] };
const done = (youtube?: { url: string; next?: YoutubeNext }): PlayerVideoCardData => ({ state: "video", cvUrl: "", video: DONE_VIDEO, ...(youtube ? { youtube } : {}) });
const detail = (card: PlayerVideoCardData) => renderToStaticMarkup(React.createElement(AppRouterContext.Provider, { value: router }, React.createElement(PlayerVideoDetail, { card, onDone: () => undefined })));

test("on the Done card the step sits under \"You approved this video.\" and only with the youtube data the server sends (approved, shortlist_v1 on)", () => {
  const withStep = detail(done({ url: "" }));
  assert.ok(withStep.includes("You approved this video.") && withStep.includes("Upload your video to YouTube") && withStep.includes("I&#x27;ve uploaded it"));
  assert.ok(withStep.indexOf("You approved this video.") < withStep.indexOf("Upload your video to YouTube"), "under the approval line");
  assert.ok(withStep.indexOf("Upload your video to YouTube") < withStep.indexOf("Your files"), "above the list of every file");
  const without = detail(done());
  assert.ok(without.includes("You approved this video.") && !without.includes("Upload your video to YouTube") && !without.includes("uploaded it"), "setting off: today's card");
  assert.ok(without.includes("Your files"), "the files stay on the card");
  const review = detail({ state: "video", cvUrl: "", video: { ...DONE_VIDEO, status: "player_review" } });
  assert.ok(!review.includes("Upload your video to YouTube"), "not approved yet: no step");
});
