import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { PARENT_NOT_CONNECTED, PRIVACY_COPY, PRIVACY_TICK_REFUSED, PRIVACY_TICKS, PRIVACY_URL } from "../src/lib/privacy";
import type { LinkTick } from "../src/lib/privacy";

/* Issue #791: the Privacy Policy tick of the set-password form, on both pages an invite link opens. */
const window = new Window({ url: "https://portal.test/accept-invite" });
const sent: Record<string, unknown>[] = [], assigned: string[] = [];
let answer: () => Response = () => Response.json({ status: true, redirectTo: "/player/home" });
Object.assign(globalThis, {
  React, window, document: window.document, FormData: window.FormData, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true,
  location: { origin: "https://portal.test", search: "", assign: (url: string) => { assigned.push(url); } },
  fetch: async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body) as Record<string, unknown>); return answer(); },
});
const { ResetPasswordForm } = await import("../src/components/reset-password-form");

async function form(props: { acceptInvite?: boolean; privacyTick?: LinkTick | null }) {
  sent.length = assigned.length = 0;
  const container = document.createElement("div"), root = createRoot(container);
  document.body.appendChild(container);
  await act(async () => root.render(React.createElement(ResetPasswordForm, { linkToken: "made-up", ...props })));
  for (const input of container.querySelectorAll<HTMLInputElement>("input[type=password]")) input.value = "Made-Up-Value-1";
  const box = container.querySelector<HTMLInputElement>("input[type=checkbox]");
  return { box, container, text: () => container.textContent ?? "", submit: () => act(async () => { container.querySelector("form")!.requestSubmit(); }), unmount: () => act(async () => root.unmount()) };
}

for (const acceptInvite of [true, false]) for (const privacyTick of ["player", "guardian", "parent"] as const) {
  test(`${acceptInvite ? "/accept-invite" : "/reset-password"}: the ${privacyTick} tick is unticked, links the policy and must be ticked before anything is sent`, async () => {
    const page = await form({ acceptInvite, privacyTick });
    assert.ok(page.text().includes(PRIVACY_TICKS[privacyTick].label));
    assert.equal(page.container.querySelector("a.link")?.getAttribute("href"), PRIVACY_URL);
    assert.equal(page.box!.checked, false);
    await page.submit();
    assert.deepEqual(sent, []);
    assert.ok(page.text().includes(PRIVACY_COPY.setPasswordTickMissing));
    assert.equal(page.box!.getAttribute("aria-invalid"), "true");
    page.box!.checked = true;
    await page.submit();
    assert.deepEqual(sent, [{ newPassword: "Made-Up-Value-1", token: "made-up", privacyTick }]);
    assert.deepEqual(assigned, ["/player/home"]);
    await page.unmount();
  });
}

test("a link with no tick (staff, partner, reset) shows none and sends none; a tick the server asks for after all is a clear message, not a dead link", async () => {
  for (const acceptInvite of [true, false]) {
    answer = () => Response.json(PRIVACY_TICK_REFUSED, { status: 400 });
    const page = await form({ acceptInvite });
    assert.equal(page.box, null);
    await page.submit();
    assert.deepEqual(sent, [{ newPassword: "Made-Up-Value-1", token: "made-up" }]);
    assert.ok(page.text().includes(PRIVACY_TICK_REFUSED.error));
    assert.doesNotMatch(page.text(), /Invalid or expired link/);
    await page.unmount();
  }
});

test("a parent's link that is not connected to a player says so before a password is typed; a page opened earlier says it on submit, and neither calls the link dead", async () => {
  for (const acceptInvite of [true, false]) {
    const early = await form({ acceptInvite, privacyTick: "not_connected" });
    assert.equal(early.container.querySelector("form, input"), null);
    assert.ok(early.container.querySelector('[role="alert"]')?.textContent?.includes(PARENT_NOT_CONNECTED.error));
    await early.unmount();
    answer = () => Response.json(PARENT_NOT_CONNECTED, { status: 400 });
    const late = await form({ acceptInvite, privacyTick: "parent" });
    late.box!.checked = true;
    await late.submit();
    assert.ok(late.text().includes(PARENT_NOT_CONNECTED.error));
    assert.doesNotMatch(late.text(), /Invalid or expired link/);
    await late.unmount();
  }
});
