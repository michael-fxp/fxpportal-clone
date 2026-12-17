import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { PlayerDetail } from "../src/lib/player-detail";

/*
 * A portal-only player (a `skipped-` contact: staging approves with GHL read-only) has no GHL contact for the Edit player save to write to, so there is no edit form
 * and Edit is disabled. Hovering it must say why; it only said "Edit", so admins read the disabled pencil as "the Edit player modal does not open".
 */
const window = new Window({ url: "https://portal.test/players/skipped-1" });
Object.assign(globalThis, {
  React, window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, MutationObserver: window.MutationObserver, DOMRect: window.DOMRect, CustomEvent: window.CustomEvent,
  getComputedStyle: window.getComputedStyle.bind(window), ResizeObserver: window.ResizeObserver,
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0), cancelAnimationFrame: (id: number) => clearTimeout(id), IS_REACT_ACT_ENVIRONMENT: true,
});
const { EagerPlayerDetailView: PlayerDetailView } = await import("./player-detail-eager-parts");

const NOW = Date.parse("2026-12-18T00:00:00.000Z");
const detail = (edit: boolean): PlayerDetail => ({
  player: {
    id: "skipped-1", name: "Alex P.", window: "Single", passportRegion: "", passportCountry: [], positions: [], partners: [], cvUrl: "", videoUrl: "", tmUrl: "", age: null,
    preferredCountries: [], club: "", paymentPlan: "", dateOfBirth: null, email: "alex@example.test", phone: "", programStatus: "", list: null,
  },
  submission: null, closer: null, payment: null, pause: null, guardian: null, cv: null, activity: [],
  nextAction: { kind: "none", title: "No pending action", description: "Nothing needs your attention for this player." },
  ...(edit ? { edit: { fields: [] } } : { portalOnly: true }),
} as PlayerDetail);

async function hoverEdit(edit: boolean) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(PlayerDetailView, { detail: detail(edit), now: NOW, tab: "overview", onTabChange: () => undefined })));
  const button = container.querySelector<HTMLButtonElement>("button[aria-label=Edit]")!;
  await act(async () => {
    // The tooltip's wrapper takes the hover (a disabled button gets no pointer events); Radix opens it on focus at once, as on a hover after its delay.
    button.parentElement!.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }) as unknown as Event);
    await new Promise(resolve => setTimeout(resolve, 50));
  });
  const tooltip = document.querySelector("[role=tooltip]")?.textContent ?? "";
  await act(async () => root.unmount());
  container.remove();
  return { disabled: button.disabled, tooltip };
}

test("a portal-only player: Edit is disabled and its tooltip says the player is not in GHL yet", async () => {
  const off = await hoverEdit(false);
  assert.equal(off.disabled, true);
  assert.match(off.tooltip, /The player is not in GHL yet/);
});

test("a player in GHL: Edit is enabled and its tooltip is just Edit", async () => {
  const on = await hoverEdit(true);
  assert.equal(on.disabled, false);
  assert.equal(on.tooltip, "Edit");
});
