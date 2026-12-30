import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { CV_RECORD_APPROVAL } from "../src/lib/cv-player-approval";
import type { CvReview } from "../src/lib/cv";

/* Issue #819: the dialog that records the player's approval is for the PDF it was opened for. Made-up player; the server's answers are canned. */
const window = new Window({ url: "https://portal.test/cv-review/c-1" });
const sent: unknown[] = [];
Object.assign(globalThis, {
  React, window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, MutationObserver: window.MutationObserver, DOMRect: window.DOMRect, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter, KeyboardEvent: window.KeyboardEvent, MouseEvent: window.MouseEvent, FocusEvent: window.FocusEvent, HTMLInputElement: window.HTMLInputElement,
  getComputedStyle: window.getComputedStyle.bind(window), ResizeObserver: window.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0), cancelAnimationFrame: (id: number) => clearTimeout(id),
  requestIdleCallback: (callback: () => void) => setTimeout(callback, 0), cancelIdleCallback: (id: number) => clearTimeout(id), self: globalThis,
  fetch: async (_url: string, init: RequestInit = {}) => { sent.push(JSON.parse(String(init.body))); return Response.json({ changed: true }); },
});
const { createRoot } = await import("react-dom/client");
const { CvReviewDetail } = await import("../src/components/cv-review-detail");

test("a refresh that brings another PDF closes the open dialog, so the approval is never recorded for a PDF it was not opened for", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const show = (pdfRef: string, fileName: string) => act(async () => root.render(React.createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never },
    React.createElement(CvReviewDetail, { now: 0, approvalRef: pdfRef, review: { contactId: "c-1", playerName: "Made Up", source: "own", status: "approved", hasFile: true, reviewUrl: null, updatedAt: "2026-11-18T10:00:00.000Z", fileName, pdfRef, approvedAt: null, history: [] } as unknown as CvReview }))));
  const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent?.trim() === label);
  const press = (label: string) => act(async () => button(label)!.click());
  try {
    await show("a".repeat(16), "first.pdf");
    await press(CV_RECORD_APPROVAL);
    assert.ok(button("Record approval"));
    await show("b".repeat(16), "second.pdf");
    assert.equal(button("Record approval"), undefined);
    await press(CV_RECORD_APPROVAL);
    await press("Record approval");
    assert.deepEqual(sent, [{ pdfRef: "b".repeat(16) }]);
    assert.equal(button(CV_RECORD_APPROVAL), undefined, "recorded: the action is gone");
  } finally { await act(async () => root.unmount()); container.remove(); }
});

/* Issue #898: the server answers and the refreshed page is drawn only when the test says so, to see the buttons in between. */
async function heldPage(review: Partial<CvReview>) {
  const answers: ((response: Response) => void)[] = [], usual = globalThis.fetch;
  let draw = () => {};
  globalThis.fetch = (() => new Promise<Response>(answer => { answers.push(answer); })) as typeof fetch;
  // A refresh that stays pending, as Next's does while it fetches: the transition is drawn when `draw()` is called.
  const Incoming = ({ wait }: { wait: Promise<void> | null }) => { if (wait) React.use(wait); return null; };
  function Page() {
    const [wait, setWait] = React.useState<Promise<void> | null>(null);
    const [router] = React.useState(() => ({ refresh: () => setWait(new Promise<void>(resolve => { draw = resolve; })) }));
    return React.createElement(AppRouterContext.Provider, { value: router as never },
      React.createElement(React.Suspense, null, React.createElement(Incoming, { wait })),
      React.createElement(CvReviewDetail, { now: 0, review: { contactId: "c-1", playerName: "Made Up", source: "own", hasFile: true, reviewUrl: null, updatedAt: "2026-11-18T10:00:00.000Z", history: [], ...review } as unknown as CvReview }));
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(Page)));
  const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent?.trim() === label);
  return {
    button, answers,
    press: (label: string) => act(async () => button(label)!.click()),
    answer: (status = 200) => act(async () => { answers.at(-1)!(Response.json(status === 200 ? { changed: true } : {}, { status })); }),
    draw: () => act(async () => { draw(); }),
    unmount: async () => { globalThis.fetch = usual; await act(async () => root.unmount()); container.remove(); },
  };
}
const off = (item: HTMLButtonElement | undefined) => item?.getAttribute("aria-disabled") === "true" && item.getAttribute("aria-busy") === "true" && !item.disabled;

test("issue #898: Replace approved CV sends one file for two presses and stays off, with its words and the focus, until the new page is drawn; a refusal turns it on", async () => {
  const page = await heldPage({ status: "approved", updateRequest: { note: "New club", createdAt: "2026-11-18T10:00:00.000Z" } } as never);
  const replace = () => page.button("Replace approved CV")!;
  try {
    const input = document.querySelector<HTMLInputElement>("#cv-replace-file")!;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["%PDF-1.4\n"], "updated.pdf", { type: "application/pdf" })] });
    await act(async () => { input.dispatchEvent(new window.Event("change", { bubbles: true }) as unknown as Event); });
    replace().focus();
    await act(async () => { replace().click(); replace().click(); });
    await page.press("Replace approved CV");
    assert.equal(page.answers.length, 1);
    assert.ok(off(replace()));
    assert.equal(page.button("Decline")!.disabled, true, "the other button waits");
    await page.answer(500);
    assert.ok(!off(replace()) && !replace().disabled, "on again after the refusal");
    assert.ok(document.activeElement === replace(), "the focus is on the button");
    assert.ok(document.body.textContent!.includes("The CV could not be replaced."));
    await page.press("Replace approved CV");
    await page.answer();
    assert.ok(off(replace()), "the server said yes, the new page is not drawn yet");
    await page.draw();
    assert.ok(!off(replace()) && !replace().disabled);
  } finally { await page.unmount(); }
});

test("issue #898: a window's button sends once, and the window stays busy until the new page is drawn, then closes", async () => {
  const page = await heldPage({ status: "own_check" });
  try {
    await page.press("Fail the check");
    await page.press("Not a CV");
    const send = page.button("Send note")!;
    await act(async () => { send.click(); send.click(); });
    assert.equal(page.answers.length, 1);
    assert.ok(off(send));
    await page.answer();
    assert.ok(send.isConnected && off(send), "still open and busy before the redraw");
    assert.equal(page.button("Fail the check")!.disabled, true);
    await page.draw();
    assert.equal(send.isConnected, false, "closed with the new page");
    assert.equal(page.button("Fail the check")!.disabled, false);
  } finally { await page.unmount(); }
});
