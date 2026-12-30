import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { checkGeneratedPassword, GENERATED_PASSWORD_REFUSED } from "../src/lib/generated-password";
import { copied, mount, server } from "./generated-password-dom";

/*
 * Issue #900: the Invite user form (the Users modal and /users/new) shows a password generated in the admin's browser for this one account, in place of the shared default.
 * It is read only and masked until shown, with show/hide, Regenerate and Copy, and stays on the result screen until Done. Fictional data only.
 */
const { InviteForm } = await import("../src/components/invite-form");
const HELP = "Give this password to the user. They choose their own at first sign-in. You cannot see it again after you close this window.";
const created = () => Response.json({ id: "new-1", status: "invited" }, { status: 201 });

async function open(props: { onInvited?: (name: string) => void; onCancel?: () => void; onBusyChange?: (busy: boolean) => void } = {}) {
  server.sent.length = 0; copied.length = 0; server.answer = async () => created();
  const page = await mount(React.createElement(InviteForm, props));
  return { ...page, invite: async (name: string) => { page.fill("name", name); page.fill("email", "sam@example.test"); await page.submit(); } };
}

test("the form opens with a generated password in a read-only Password field, masked, never offered to a password manager and never part of a plain submit", async () => {
  const page = await open(), field = page.password();
  assert.equal(field.value.length, 16);
  assert.deepEqual(checkGeneratedPassword(field.value), { ok: true });
  assert.equal(field.type, "password", "masked by default");
  assert.equal(field.readOnly, true);
  assert.equal(field.getAttribute("autocomplete"), "off");
  assert.equal(field.getAttribute("name"), null, "a submit before the script runs cannot carry it");
  assert.equal(field.closest(".auth-password")!.querySelector("label")!.textContent, "Password");
  assert.equal(field.closest(".auth-password")!.querySelector(".field-help")!.textContent, HELP);
  assert.doesNotMatch(page.text(), /default password/i);
  for (const label of ["Regenerate password", "Copy password", "Show password"]) assert.ok(page.button(label), label);
  await page.unmount();
});

test("the page the server renders holds no password: the value is made in the browser", () => {
  const html = renderToStaticMarkup(React.createElement(InviteForm));
  assert.match(html, /<input[^>]*value=""[^>]*readOnly=""|<input[^>]*readOnly=""[^>]*value=""/i);
  assert.match(/<button\b[^>]*>(?:<[^>]*>)*Invite account/.exec(html)![0], /\sdisabled=""/, "nothing can be sent before the password is there");
});

test("the value stays masked through Regenerate and Copy writes it; show reveals it, stays on through Regenerate, and hide masks it again", async () => {
  const page = await open(), first = page.password().value;
  await page.press("Regenerate password");
  const second = page.password().value;
  assert.notEqual(second, first);
  assert.deepEqual(checkGeneratedPassword(second), { ok: true });
  assert.equal(page.password().type, "password", "a regenerated value stays masked");

  await page.press("Copy password");
  assert.deepEqual(copied, [second], "Copy writes the real value while it is masked");
  assert.ok(page.button("Copied"), "Copy turns to a tick");

  await page.press("Show password");
  assert.deepEqual([page.password().type, page.password().value], ["text", second]);
  await page.press("Regenerate password");
  const third = page.password().value;
  assert.notEqual(third, second);
  assert.equal(page.password().type, "text", "the admin chose show");
  await page.press("Show password");
  assert.deepEqual([page.password().type, page.password().value], ["password", third]);
  await page.unmount();
});

test("the invite sends the field's password; Regenerate is off while it is sent; the result keeps the same password, masked again, with show/hide and Copy until Done", async () => {
  const done: string[] = [];
  const busy: boolean[] = [];
  const page = await open({ onInvited: name => done.push(name), onCancel: () => undefined, onBusyChange: value => busy.push(value) }), password = page.password().value;
  let finish!: (response: Response) => void;
  server.answer = () => new Promise<Response>(resolve => { finish = resolve; });
  await page.press("Show password");
  await page.invite("Sam Example");
  assert.deepEqual(server.sent, [{ url: "/api/users", method: "POST", body: { name: "Sam Example", email: "sam@example.test", role: "staff", hubs: server.sent[0]!.body.hubs, password } }]);
  assert.equal(page.button("Regenerate password")!.disabled, true, "off while the invite is sent");
  assert.equal(page.button("Inviting…")!.disabled, true);
  assert.equal(page.button("Cancel")!.disabled, true, "Cancel is off while the invite is sent");
  assert.equal(busy.at(-1), true, "the modal is told the form is busy, so it does not close");
  await act(async () => { finish(created()); });
  assert.equal(busy.at(-1), false);

  assert.match(page.text(), /Account created for Sam Example/);
  assert.equal(page.password().value, password, "the same password as in the form");
  assert.equal(page.password().readOnly, true);
  assert.equal(page.button("Regenerate password"), undefined, "Regenerate is gone");
  assert.equal(page.password().type, "password", "the result opens masked, even after show in the form");
  await page.press("Copy password");
  assert.deepEqual(copied, [password]);
  await page.press("Show password");
  assert.deepEqual([page.password().type, page.password().value], ["text", password]);
  await page.press("Show password");
  assert.equal(page.password().type, "password");
  assert.equal(page.button("Invite another"), undefined);
  assert.deepEqual(done, [], "the modal stays until Done");
  await page.press("Done");
  assert.deepEqual(done, ["Sam Example"]);
  assert.ok(!done.join().includes(password), "what the page is told after Done holds no password");
  await page.unmount();
});

test("a server refusal shows as an alert under the buttons; the form and its password stay", async () => {
  const page = await open({ onCancel: () => undefined }), password = page.password().value;
  server.answer = async () => Response.json({ error: GENERATED_PASSWORD_REFUSED }, { status: 400 });
  await page.invite("Sam Example");
  const alert = [...document.body.querySelectorAll<HTMLElement>("[role=alert], .alert, .ds-alert")].find(node => node.textContent?.includes(GENERATED_PASSWORD_REFUSED));
  assert.ok(alert, "the refusal is shown");
  const footer = document.body.querySelector(".modal__footer")!;
  assert.ok(footer.compareDocumentPosition(alert) & 4, "the alert comes after the buttons");
  assert.equal(alert.closest("form"), footer.closest("form"), "in the same form");
  assert.doesNotMatch(page.text(), /Account created/);
  assert.equal(page.password().value, password);
  assert.equal(page.button("Regenerate password")!.disabled, false, "Regenerate is back on");
  await page.unmount();
});

test("on /users/new, Invite another opens a fresh form with a new password; two forms never share one", async () => {
  const page = await open(), first = page.password().value;
  await page.invite("Sam Example");
  assert.equal(page.password().value, first);
  assert.equal(page.button("Done"), undefined);
  await page.press("Invite another");
  const second = page.password().value;
  assert.notEqual(second, first);
  assert.deepEqual(checkGeneratedPassword(second), { ok: true });
  assert.ok(page.button("Regenerate password"), "the form is back");
  assert.equal(document.body.querySelector<HTMLInputElement>('input[name="name"]')!.value, "", "the fields are empty");
  await page.unmount();
  const other = await open();
  assert.ok(![first, second].includes(other.password().value), "another open, another password");
  await other.unmount();
});

test("the Users page and the two user pages no longer take or show a shared password", async () => {
  const { readFileSync } = await import("node:fs");
  for (const file of ["src/components/users-page.tsx", "src/components/invite-form.tsx", "src/app/(app)/users/page.tsx", "src/app/(app)/users/new/page.tsx"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /default-password|defaultPassword|Default password|the default password/, file);
  }
});
