import assert from "node:assert/strict";
import { test } from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act, createElement as h } from "react";
import type { PlayerVideoCardData } from "../src/lib/video";

/* Issue #875: the moment the footage is sent. The step runs in a DOM (happy-dom), which has no layout: the test records which element is brought into view. */
const window = new Window({ url: "https://portal.test/player/home?step=video" });
// React decides at load whether the browser has `input` events: the document must exist before react-dom is imported.
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, HTMLInputElement: window.HTMLInputElement, HTMLFormElement: window.HTMLFormElement, Node: window.Node, Element: window.Element, MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle.bind(window), sessionStorage: window.sessionStorage, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0), ResizeObserver: window.ResizeObserver, Event: window.Event });
const { createRoot } = await import("react-dom/client");
const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
const { topLoader } = await import("@fxp/design-system");
const { ExtraClipsForm, PlayerVideoStepView } = await import("../src/components/player-video-board");

const FORM: PlayerVideoCardData = { state: "form", cvUrl: "" };
const video = (status: "admin_review" | "files_missing" | "editing"): PlayerVideoCardData => ({ state: "video", cvUrl: "", shortlist: { form: null },
  video: { status, onScreenLabel: "", clipNote: "", missingFilesNote: null, revisionsLeft: 3, photos: [], clips: [], finalUrl: "", revisions: [] } });

test("AC1, AC7: a send swaps the form for the Shortlist form's button, in view and with the focus; no other change moves the page", async () => {
  const shown: unknown[] = [];
  window.HTMLElement.prototype.scrollIntoView = function (this: unknown) { shown.push(this); };
  const host = window.document.createElement("div"); window.document.body.append(host);
  const root = createRoot(host as never);
  const draw = (card: PlayerVideoCardData) => act(async () => root.render(h(AppRouterContext.Provider, { value: { refresh: () => undefined } as never }, h(PlayerVideoStepView, { card, onChanged: () => undefined }))));
  const button = () => host.querySelector('a[href="/player/shortlist"]');
  /** Whether the page moved since the last call, and then to the element that holds the button and the focus. */
  const moved = () => { const [last] = shown.splice(0).slice(-1) as { contains: (node: unknown) => boolean }[]; return last ? last.contains(button()) && window.document.activeElement === (last as unknown) : false; };

  await draw(FORM); moved();
  assert.equal(button(), null);
  await draw(video("admin_review"));
  assert.equal(button()?.textContent, "Open Shortlist form"); assert.equal(moved(), true, "footage sent");
  await draw(video("editing")); assert.equal(moved(), false, "an editor starts: the player stays where they are");
  await draw(video("files_missing")); assert.equal(moved(), false);
  await draw(video("admin_review")); assert.equal(moved(), true, "the missing files sent");
  await act(async () => root.unmount());

  const second = createRoot(host as never);
  await act(async () => second.render(h(AppRouterContext.Provider, { value: { refresh: () => undefined } as never }, h(PlayerVideoStepView, { card: video("admin_review"), onChanged: () => undefined }))));
  assert.equal(moved(), false, "opened with the video there already");
  await act(async () => second.unmount());
});

/* Issue #898: the step's buttons. Each request is answered by the test, and so is the reload of the step (`onChanged`). */
const review = (status: "player_review" | "files_missing"): PlayerVideoCardData => ({ state: "video", cvUrl: "", video: { status, onScreenLabel: "", clipNote: "", missingFilesNote: null, revisionsLeft: 3, finalUrl: "",
  revisions: [], photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ url: `/api/player/video/files/${"a".repeat(32)}.mp4`, title: "", timestamps: "0:00 - 0:10", durationSeconds: 135, linkKind: null }] } });

async function press898(element: React.ReactElement) {
  const sent: string[] = [], original = globalThis.fetch;
  let answer = Promise.withResolvers<Response>();
  globalThis.fetch = (async (url: string, init?: { method?: string }) => { if (init?.method !== "POST") return new Response("{}", { status: 404 }); sent.push(url); return answer.promise; }) as never;
  const host = window.document.createElement("div"); window.document.body.append(host);
  const root = createRoot(host as never);
  await act(async () => root.render(h(AppRouterContext.Provider, { value: { refresh: () => undefined } as never }, element)));
  const button = (words: string) => [...host.querySelectorAll("button")].find(item => item.textContent === words)!;
  return {
    host, sent, button,
    reply: (response: Response) => act(async () => { answer.resolve(response); answer = Promise.withResolvers<Response>(); }),
    state: (words: string) => [button(words)?.getAttribute("aria-disabled"), button(words)?.getAttribute("aria-busy"), button(words)?.disabled],
    bar: () => topLoader.state().phase !== "idle",
    done: async () => { await act(async () => { topLoader.arrive(); }); await act(async () => root.unmount()); host.remove(); globalThis.fetch = original; },
  };
}
const OFF = ["true", "true", false], ON = [null, null, false];

test("#898: Approve video sends once, and is off with the bar until the step is reloaded; an error turns it on again with the focus and the message", async () => {
  const reload = Promise.withResolvers<void>();
  const page = await press898(h(PlayerVideoStepView, { card: review("player_review"), onChanged: () => reload.promise }));
  const approve = page.button("Approve video");
  approve.focus();
  await act(async () => { approve.click(); approve.click(); });
  assert.deepEqual([page.sent, page.state("Approve video"), page.bar()], [["/api/player/video/decision"], OFF, true]);
  await page.reply(Response.json({ error: "Try later." }, { status: 500 }));
  assert.deepEqual([page.state("Approve video"), page.bar(), page.host.textContent!.includes("Try later."), window.document.activeElement === approve], [ON, false, true, true]);
  await act(async () => { approve.click(); });
  await page.reply(Response.json({ changed: true }));
  assert.deepEqual([page.sent.length, page.state("Approve video"), page.bar()], [2, OFF, true], "saved, and the step is still being reloaded");
  await act(async () => reload.resolve());
  assert.deepEqual([page.state("Approve video"), page.bar()], [ON, false]);
  await page.done();
});

test("#898: an approval that opens the next page leaves Approve video off and the bar on", async () => {
  const opened: string[] = [];
  Object.defineProperty(window.location, "assign", { configurable: true, value: (href: string) => { opened.push(href); } });
  const page = await press898(h(PlayerVideoStepView, { card: review("player_review"), onChanged: () => undefined }));
  await act(async () => { page.button("Approve video").click(); });
  await page.reply(Response.json({ form: true }));
  assert.deepEqual([opened, page.state("Approve video"), page.bar()], [["/player/shortlist"], OFF, true]);
  await page.done();
});

test("#898: Send for review and Request a revision each send once and stay off, saying Sending…, until the step is reloaded", async () => {
  for (const [status, words] of [["files_missing", "Send for review"], ["player_review", "Request a revision"]] as const) {
    const reload = Promise.withResolvers<void>();
    const page = await press898(h(PlayerVideoStepView, { card: review(status), onChanged: () => reload.promise }));
    const note = page.host.querySelector("textarea")!;
    if (status === "player_review") await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!.call(note, "Cut the first clip");
      note.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event);
    });
    const send = page.button(words);
    await act(async () => { send.click(); send.click(); });
    assert.deepEqual([page.sent.length, send.textContent, page.state("Sending…"), page.bar()], [1, "Sending…", OFF, true], words);
    await page.reply(Response.json({ changed: true }));
    await act(async () => { send.click(); });
    assert.deepEqual([page.sent.length, send.textContent, page.bar()], [1, "Sending…", true], `${words}: saved, and the step is still being reloaded`);
    await act(async () => reload.resolve());
    assert.deepEqual([page.state(words), page.bar()], [ON, false], words);
    await page.done();
  }
});

test("#898: Send extra clips sends once, and the bar stays until the screen around it is redrawn", async () => {
  const reload = Promise.withResolvers<void>();
  const page = await press898(h(ExtraClipsForm, { feedbackId: null, onChanged: () => reload.promise }));
  await act(async () => { page.button("or paste a link").click(); });
  await act(async () => {
    const box = page.host.querySelector('input[type="url"]')!;
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(box, "https://youtu.be/v0000000001");
    box.dispatchEvent(new window.Event("input", { bubbles: true }) as never);
  });
  await act(async () => { page.button("Single clip").click(); });
  const send = page.button("Send extra clips");
  await act(async () => { send.click(); send.click(); });
  assert.deepEqual([page.sent, send.textContent, send.getAttribute("aria-disabled"), page.bar()], [["/api/player/market/extra-clips"], "Loading…", "true", true]);
  await page.reply(Response.json({ count: 1 }));
  assert.deepEqual([page.host.textContent!.includes("1 clip sent."), page.bar()], [true, true]);
  await act(async () => reload.resolve());
  assert.equal(page.bar(), false);
  await page.done();
});
