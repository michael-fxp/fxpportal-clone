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
