import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { CvLinkPreview, CvLinkRun } from "../src/lib/cv-link-switch";

/*
 * Issue #652 (PR #669 review): the card as an admin uses it. Update stays off until a Preview has run; Preview and the confirm box both show the address the links get; an Update the server
 * refuses leaves the confirm box open with the reason; a finished Update lists the players it skipped under their reason. Made-up players; the server's answers are canned.
 */
const window = new Window({ url: "https://portal.test/players/import" });
const bodies: { dryRun: boolean }[] = [];
let answer: (body: { dryRun: boolean }) => Response = () => new Response("unset", { status: 500 });
Object.assign(globalThis, {
  React, window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, MutationObserver: window.MutationObserver, DOMRect: window.DOMRect, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter, KeyboardEvent: window.KeyboardEvent, MouseEvent: window.MouseEvent, FocusEvent: window.FocusEvent, HTMLInputElement: window.HTMLInputElement,
  getComputedStyle: window.getComputedStyle.bind(window), ResizeObserver: window.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0), cancelAnimationFrame: (id: number) => clearTimeout(id),
  requestIdleCallback: (callback: () => void) => setTimeout(callback, 0), cancelIdleCallback: (id: number) => clearTimeout(id), self: globalThis,
  fetch: async (_url: string, init: RequestInit) => { const body = JSON.parse(String(init.body)) as { dryRun: boolean }; bodies.push(body); return answer(body); },
});
const { CvLinkSwitchCard } = await import("../src/components/cv-link-switch-card");

const TARGET = "https://portal.example.test";
const NONE = { not_in_ghl: 0, already_portal: 0, no_portal_cv: 0, no_partner_copy: 0, check_failed: 0, changed_in_ghl: 0, too_large: 0, rejected: 0 };
const preview: CvLinkPreview = { dryRun: true, toSwitch: 2, unchecked: 0, next: [{ contactId: "p1", name: "Ann One", from: "https://drive.google.com/file/d/AAAAAAAAAA/view" }], target: TARGET, writes: { allowed: true }, skipped: NONE, skips: [] };
const run: CvLinkRun = { dryRun: false, switched: 1, unchanged: 0, skippedNow: 1, failed: null, remaining: 0, target: TARGET, writes: { allowed: true }, skipped: { ...NONE, rejected: 1 }, skips: [{ contactId: "p2", name: "Bo Two", reason: "rejected" }] };

async function mount() {
  bodies.length = 0;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(CvLinkSwitchCard)));
  const button = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(entry => entry.textContent?.trim() === label)!;
  const press = (label: string) => act(async () => { button(label).click(); });
  return { button, press, text: () => document.body.textContent ?? "", unmount: () => act(async () => { root.unmount(); container.remove(); }) };
}

test("Update is off until a Preview has run; Preview shows the target address and then Update is on", async () => {
  const card = await mount();
  try {
    assert.equal(card.button("Update").disabled, true, "no Preview yet");
    assert.equal(card.button("Preview").disabled, false);
    answer = () => Response.json(preview);
    await card.press("Preview");
    assert.deepEqual(bodies, [{ dryRun: true }]);
    assert.match(card.text(), /Preview only, nothing changed: 2 players would change\./);
    assert.match(card.text(), /Links get the address https:\/\/portal\.example\.test\/cv\/<contact ID>\./);
    assert.match(card.text(), /Ann One/);
    assert.equal(card.button("Update").disabled, false);
  } finally { await card.unmount(); }
});

test("the confirm box shows the same target address; an Update the server refuses keeps the box open with the reason and writes nothing; a second try that works lists the skipped player under its reason", async () => {
  const card = await mount();
  try {
    answer = () => Response.json(preview);
    await card.press("Preview");
    await card.press("Update");
    assert.match(card.text(), /Writes https:\/\/portal\.example\.test\/cv\/<contact ID> to the GHL CV Link of up to 25 players/);
    answer = body => body.dryRun ? Response.json(preview) : Response.json({ error: "GHL is read-only here, so Update changes nothing. Preview still works." }, { status: 409 });
    await act(async () => { [...document.body.querySelectorAll<HTMLButtonElement>("button")].filter(entry => entry.textContent?.trim() === "Update").at(-1)!.click(); });
    assert.deepEqual(bodies.map(body => body.dryRun), [true, false]);
    assert.match(card.text(), /GHL is read-only here, so Update changes nothing\./);
    assert.match(card.text(), /Writes https:\/\/portal\.example\.test\/cv\/<contact ID>/, "the box is still open");
    answer = () => Response.json(run);
    await act(async () => { [...document.body.querySelectorAll<HTMLButtonElement>("button")].filter(entry => entry.textContent?.trim() === "Update").at(-1)!.click(); });
    assert.match(card.text(), /CV links switched: 1\. Already switched meanwhile: 0\. Skipped just now: 1 \(listed below\)\. Remaining: 0\./);
    assert.match(card.text(), /GHL or the portal refused the change for this player: 1/);
    assert.match(card.text(), /Bo Two/);
    assert.doesNotMatch(card.text(), /Writes https/, "the box closed after the Update");
  } finally { await card.unmount(); }
});
