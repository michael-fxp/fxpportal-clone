import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { act } from "react";
import { checkGeneratedPassword, GENERATED_PASSWORD_REFUSED } from "../src/lib/generated-password";
import type { UserRow } from "../src/components/user-actions";
import { copied, mount, server, window } from "./generated-password-dom";

/*
 * Issue #900: the Reset password modal of the Users table. It opens with a password generated for the one account, read only and masked until shown, with show/hide, Regenerate and Copy. Confirm sends
 * that password; the modal then stays open with it until Done. Cancel, Escape and the close button before Confirm send nothing. Fictional data only.
 */
const { AdminPasswordResetModal } = await import("../src/components/admin-password-reset-modal");
const { UsersPage } = await import("../src/components/users-page");
const USER: UserRow = { id: "staff-1", name: "Sam Example", email: "sam@example.test", role: "staff", status: "active", createdAt: "2026-12-01 10:00:00", hubs: ["recruitment"], ghlUserId: null };
const HELP = "Give this password to the user. They choose their own at first sign-in. You cannot see it again after you close this window.";
const QUESTION = "Reset the password for Sam Example (sam@example.test)? They will be signed out everywhere and must choose a new password at next sign-in. Account status and access stay unchanged; disabled accounts and expired invitations remain blocked.";

async function open() {
  server.sent.length = 0; copied.length = 0; server.answer = async () => Response.json({ success: true });
  const done: string[] = [], cancelled: number[] = [];
  const page = await mount(React.createElement(AdminPasswordResetModal, { user: USER, onDone: (message: string) => done.push(message), onCancel: () => cancelled.push(1) }));
  return { ...page, done, cancelled, dialog: () => document.body.querySelector<HTMLElement>('[role="dialog"]')! };
}

test("the modal is titled Reset password, keeps its question, and holds a form with a generated password: read only, masked, with show/hide, Regenerate and Copy", async () => {
  const page = await open(), field = page.password();
  assert.equal(page.dialog().querySelector(".modal__title")!.textContent, "Reset password");
  assert.ok(page.text().includes(QUESTION));
  assert.ok(field.closest("form"), "the field is in a form");
  assert.equal(field.closest("form")!.getAttribute("method"), "post");
  assert.deepEqual(checkGeneratedPassword(field.value), { ok: true });
  assert.deepEqual([field.value.length, field.type, field.readOnly, field.getAttribute("autocomplete"), field.getAttribute("name")], [16, "password", true, "off", null]);
  assert.equal(field.closest(".auth-password")!.querySelector("label")!.textContent, "Password");
  assert.equal(field.closest(".auth-password")!.querySelector(".field-help")!.textContent, HELP);
  for (const label of ["Regenerate password", "Copy password", "Show password", "Cancel", "Reset password"]) assert.ok(page.button(label), label);
  assert.doesNotMatch(page.text(), /default password/i);
  await page.unmount();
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
  await page.press("Show password");
  assert.deepEqual([page.password().type, page.password().value], ["text", second]);
  await page.press("Regenerate password");
  const third = page.password().value;
  assert.notEqual(third, second);
  assert.equal(page.password().type, "text", "the admin chose show");
  await page.press("Show password");
  assert.deepEqual([page.password().type, page.password().value], ["password", third]);
  assert.deepEqual(server.sent, [], "none of these sends anything");
  await page.unmount();
});

test("Confirm sends the field's password and nothing else; Regenerate and the buttons are off while it is sent; the modal stays open with the same password until Done", async () => {
  const page = await open(), password = page.password().value;
  let finish!: (response: Response) => void;
  server.answer = () => new Promise<Response>(resolve => { finish = resolve; });
  await page.press("Show password");
  await page.submit();
  assert.deepEqual(server.sent, [{ url: "/api/users/staff-1/reset-password", method: "POST", body: { password } }]);
  for (const label of ["Regenerate password", "Cancel", "Working…"]) assert.equal(page.button(label)!.disabled, true, `${label} is off while the reset is sent`);
  await act(async () => { finish(Response.json({ success: true })); });

  assert.ok(page.dialog(), "the modal stays open");
  assert.match(page.text(), /Password reset for Sam Example/);
  assert.ok(!page.text().includes(QUESTION), "the question is gone");
  assert.deepEqual([page.password().value, page.password().readOnly], [password, true], "the same password as in the form");
  assert.equal(page.button("Regenerate password"), undefined, "Regenerate is gone");
  assert.equal(page.button("Cancel"), undefined);
  assert.equal(page.password().type, "password", "the result opens masked, even after show in the form");
  await page.press("Copy password");
  assert.deepEqual(copied, [password]);
  await page.press("Show password");
  assert.deepEqual([page.password().type, page.password().value], ["text", password]);
  await page.press("Show password");
  assert.equal(page.password().type, "password");
  assert.deepEqual(page.done, []);
  await page.press("Done");
  assert.equal(page.done.length, 1);
  assert.match(page.done[0]!, /^Password reset for Sam Example\./);
  assert.ok(!page.done[0]!.includes(password), "the notice on the Users page holds no password");
  assert.deepEqual(page.cancelled, []);
  await page.unmount();
});

test("while the reset is sent, Escape and the close button do not close the modal, so the new password is never lost", async () => {
  const page = await open(), password = page.password().value;
  let finish!: (response: Response) => void;
  server.answer = () => new Promise<Response>(resolve => { finish = resolve; });
  await page.submit();
  await act(async () => { document.activeElement?.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event); });
  if (page.button("Close")) await page.press("Close");
  assert.ok(page.dialog(), "the modal stays open while busy");
  assert.deepEqual(page.cancelled, []);
  await act(async () => { finish(Response.json({ success: true })); });
  assert.equal(page.password().value, password, "the password is shown after the reset");
  await page.unmount();
});

test("Cancel, Escape and the close button before Confirm send nothing and close the modal; the shown value is thrown away", async () => {
  for (const close of ["Cancel", "Escape", "Close"]) {
    const page = await open();
    if (close === "Escape") await act(async () => { document.activeElement?.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event); });
    else await page.press(close);
    assert.deepEqual([page.cancelled.length, page.done.length, server.sent.length], [1, 0, 0], close);
    await page.unmount();
  }
});

test("a server refusal shows as an alert under the buttons; the form stays and nothing is reported as done", async () => {
  const page = await open(), password = page.password().value;
  server.answer = async () => Response.json({ error: GENERATED_PASSWORD_REFUSED }, { status: 400 });
  await page.submit();
  const alert = [...document.body.querySelectorAll<HTMLElement>("[role=alert], .alert, .ds-alert")].find(node => node.textContent?.includes(GENERATED_PASSWORD_REFUSED));
  assert.ok(alert, "the refusal is shown");
  const footer = document.body.querySelector(".modal__footer")!;
  assert.ok(footer.compareDocumentPosition(alert) & 4, "the alert comes after the buttons");
  assert.equal(alert.closest("form"), footer.closest("form"));
  assert.doesNotMatch(page.text(), /Password reset for/);
  assert.equal(page.password().value, password);
  assert.equal(page.button("Regenerate password")!.disabled, false);
  assert.deepEqual(page.done, []);
  await page.unmount();
});

test("each time the modal opens it holds a new password", async () => {
  const seen = new Set<string>();
  for (let opened = 0; opened < 5; opened++) { const page = await open(); seen.add(page.password().value); await page.unmount(); }
  assert.equal(seen.size, 5);
});

test("the Users table offers Reset password to an Admin, Staff or Closer row and not to a player, parent or partner; it opens this modal", async () => {
  const rows = (["admin", "staff", "closer", "player", "parent", "partner"] as const).map(role => ({ ...USER, id: `row-${role}`, name: `${role} row`, email: `${role}@example.test`, role, hubs: [] }));
  server.sent.length = 0; server.answer = async () => Response.json({ rows, total: rows.length });
  const page = await mount(React.createElement(UsersPage));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 260)); });
  for (const row of rows) {
    await act(async () => { page.button(`Actions for ${row.name}`)!.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }) as unknown as Event); });
    const items = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(item => item.textContent?.trim());
    assert.ok(items.includes("Edit"), `${row.role}: the menu is open (${items.join(", ")})`);
    assert.equal(items.includes("Reset password"), ["admin", "staff", "closer"].includes(row.role), row.role);
    assert.ok(!items.includes("Reset to default password"), "the old label is gone");
    if (row.role === "staff") {
      await act(async () => { [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent?.trim() === "Reset password")!.click(); });
      assert.equal(document.body.querySelector('[role="dialog"] .modal__title')?.textContent, "Reset password");
      assert.deepEqual(checkGeneratedPassword(page.password().value), { ok: true });
      await page.press("Cancel");
      assert.equal(document.body.querySelector('[role="dialog"]'), null);
    } else await act(async () => { document.activeElement?.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  }
  assert.ok(server.sent.every(request => request.method === "GET"), "opening and cancelling changed nothing");
  await page.unmount();
});
