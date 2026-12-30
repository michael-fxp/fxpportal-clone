import assert from "node:assert/strict";
import { test } from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act, createElement as h } from "react";
import type { PlayerVideoCardData } from "../src/lib/video";

/* Issue #875: the moment the footage is sent. The step runs in a DOM (happy-dom), which has no layout: the test records which element is brought into view. */
const window = new Window({ url: "https://portal.test/player/home?step=video" });
// React decides at load whether the browser has `input` events: the document must exist before react-dom is imported.
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, HTMLInputElement: window.HTMLInputElement, Node: window.Node, Element: window.Element, MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle.bind(window), sessionStorage: window.sessionStorage, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import("react-dom/client");
const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
const { PlayerVideoStepView } = await import("../src/components/player-video-board");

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
