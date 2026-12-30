import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";

/*
 * Issue #577: after a set-password link is used, the server answers with the portal to open. The form must stay busy and disabled until the browser
 * leaves, or the player clicks again and the used link answers "Invalid or expired link". An error still frees the form and shows the message.
 */
const window = new Window({ url: "https://portal.test/accept-invite" });
const assigned: string[] = [];
let answer: () => Promise<Response> = async () => Response.json({ status: true });
Object.assign(globalThis, {
  React, window, document: window.document, FormData: window.FormData, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true,
  location: { origin: "https://portal.test", search: "", assign: (url: string) => { assigned.push(url); } },
  fetch: () => answer(),
});
const { ResetPasswordForm } = await import("../src/components/reset-password-form");

async function submitPassword(props: { acceptInvite?: boolean }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(ResetPasswordForm, { linkToken: "made-up", ...props })));
  for (const input of container.querySelectorAll<HTMLInputElement>("input[type=password]")) input.value = "Made-Up-Value-1";
  await act(async () => { container.querySelector("form")!.requestSubmit(); });
  const button = container.querySelector<HTMLButtonElement>("button[type=submit], form > button:not([type=button])")!;
  const fields = [...container.querySelectorAll<HTMLInputElement>("input[type=password]")];
  return { button, fields, text: () => container.textContent ?? "", unmount: () => act(async () => root.unmount()) };
}

for (const [page, props] of [["/accept-invite", { acceptInvite: true }], ["/reset-password", {}]] as const) {
  for (const to of ["/player/home", "/parent", "/partner"]) {
    test(`${page}: a password set for an account that opens ${to} keeps the form busy until the browser leaves`, async () => {
      assigned.length = 0;
      answer = async () => Response.json({ status: true, redirectTo: to });
      const form = await submitPassword(props);
      assert.deepEqual(assigned, [to]);
      assert.equal(form.button.textContent, "Opening your portal…");
      assert.equal(form.button.getAttribute("aria-disabled"), "true");
      assert.ok(form.fields.every(field => field.disabled), "the password fields stay disabled");
      assert.doesNotMatch(form.text(), /Invalid or expired link/);
      await form.unmount();
    });
  }
}

test("/accept-invite: a used link frees the form and shows Invalid or expired link", async () => {
  answer = async () => new Response("Gone", { status: 400 });
  const form = await submitPassword({ acceptInvite: true });
  assert.equal(form.button.getAttribute("aria-disabled"), null);
  assert.equal(form.button.textContent, "Set password");
  assert.match(form.text(), /Invalid or expired link/);
  await form.unmount();
});

test("/reset-password: an account with no portal to open gets the sign-in message and a free form", async () => {
  assigned.length = 0;
  answer = async () => Response.json({ status: true });
  const form = await submitPassword({});
  assert.deepEqual(assigned, []);
  assert.equal(form.button.getAttribute("aria-disabled"), null);
  assert.match(form.text(), /Password updated\. You can now sign in\./);
  await form.unmount();
});

test("a lost connection frees the form and asks to try again", async () => {
  answer = async () => { throw new TypeError("offline"); };
  const form = await submitPassword({ acceptInvite: true });
  assert.equal(form.button.getAttribute("aria-disabled"), null);
  assert.match(form.text(), /You are offline\. Check your connection and try again\./);
  await form.unmount();
});
