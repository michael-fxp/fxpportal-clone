import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { NEXT_WINDOW_DRAFT_FAILED, NEXT_WINDOW_PRICE_ERROR } from "../src/lib/next-window";
import type { PlayerMessages } from "../src/server/messages";

/*
 * Issue #794 (PR #804 risk review): the admin's price typed into the card's own input, and the two messages pages as the next window button opens them. Made-up data; the server's
 * answers are canned.
 */
const window = new Window({ url: "https://portal.test/players/c1" });
const calls: { method: string; url: string; body?: unknown }[] = [];
Object.assign(globalThis, {
  React, window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, self: globalThis,
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0), cancelAnimationFrame: (id: number) => clearTimeout(id),
  requestIdleCallback: (callback: () => void) => setTimeout(callback, 0), cancelIdleCallback: (id: number) => clearTimeout(id),
  fetch: async (url: string, init: RequestInit = {}) => {
    calls.push({ method: init.method ?? "GET", url: String(url), ...(init.body ? { body: JSON.parse(String(init.body)) as unknown } : {}) });
    return Response.json(init.method === "PUT" ? { placed: "stage", priceMinor: 120_000, stage: 1 } : {});
  },
});
Object.assign(window.document, { oninput: null });
const { createRoot } = await import("react-dom/client");
const { NextWindowAdminCard } = await import("../src/components/next-window-admin-card");
const { PlayerMessagesView } = await import("../src/components/messages");
const { PlayerTeamThreadView } = await import("../src/components/group-messages");

async function mount(element: React.ReactElement) {
  calls.length = 0;
  const container = document.createElement("div"), router = { push() {}, replace() {}, refresh() {}, prefetch() {}, back() {}, forward() {} };
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(AppRouterContext.Provider, { value: router as never }, element)));
  return { container, text: () => container.textContent ?? "", leave: () => act(async () => { root.unmount(); container.remove(); }) };
}

test("the price as typed: 120,50 and -50 are refused, not turned into another amount; 1,200 is €1,200", async () => {
  const page = await mount(React.createElement(NextWindowAdminCard, { contactId: "c1", current: { placed: "stage", priceMinor: null, stage: 1 } }));
  const box = page.container.querySelector("input")!, save = page.container.querySelector("button")!;
  const type = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(box, value);
    box.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event);
  });
  assert.match(page.text(), /Price for this player \(€\)/);
  for (const bad of ["120,50", "-50"]) {
    await type(bad);
    assert.equal(box.value, bad, "stays as typed");
    assert.ok(page.text().includes(NEXT_WINDOW_PRICE_ERROR) && save.disabled, bad);
    await act(async () => save.click());
  }
  assert.deepEqual(calls, []);
  await type("1,200");
  await act(async () => save.click());
  assert.deepEqual(calls, [{ method: "PUT", url: "/api/players/c1/next-window", body: { priceMinor: 120_000 } }]);
  await page.leave();
});

const data: PlayerMessages = { messages: [], unread: 1, staffReadAt: null, announcements: [{ id: "a1", body: "Training camp on Friday", createdAt: "2026-12-26T09:00:00Z", read: false }] };
test("the Messages tab starts with the message and shows the announcement it marks as read", async () => {
  const page = await mount(React.createElement(PlayerMessagesView, { initial: data, prefill: "DRAFT" }));
  assert.deepEqual(calls.map(call => call.url), ["/api/player/messages/read"], "marked as read, and nothing sent");
  assert.match(page.text(), /Training camp on Friday/);
  assert.equal(page.container.querySelector("textarea")!.value, "DRAFT");
  await page.leave();
});

test("both pages: a message that could not be read leaves the composer empty with a line that says so; without a note there is no line", async () => {
  const views = { tab: (note?: string) => React.createElement(PlayerMessagesView, { initial: data, note }), thread: (note?: string) => React.createElement(PlayerTeamThreadView, { initial: data, accountId: "p1", live: false, note }) };
  for (const [name, view] of Object.entries(views)) {
    const failed = await mount(view(NEXT_WINDOW_DRAFT_FAILED));
    assert.ok(failed.text().includes(NEXT_WINDOW_DRAFT_FAILED), name);
    assert.equal(failed.container.querySelector("textarea")!.value, "", name);
    await failed.leave();
    const plain = await mount(view());
    assert.equal(plain.container.querySelector("[role=alert], [role=status], .ds-alert"), null, name);
    await plain.leave();
  }
});
