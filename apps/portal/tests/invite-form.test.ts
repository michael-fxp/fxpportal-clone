import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { InviteForm } from "../src/components/invite-form";
import { UsersPage } from "../src/components/users-page";
import { defaultPassword } from "../src/server/default-password";

/** The made-up default invite password of the tests (tests/setup-env.ts). */
const DEFAULT_PASSWORD = defaultPassword();

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

test("the invite form shows the default password, readable and copyable, from the prop", () => {
  const html = renderToStaticMarkup(React.createElement(InviteForm, { defaultPassword: DEFAULT_PASSWORD }));
  assert.match(html, /Default password/);
  assert.ok(html.includes(`value="${DEFAULT_PASSWORD}"`), "the password is in the field");
  assert.match(html, /type="text"/, "shown, not masked");
  assert.match(html, /aria-label="Copy password"/);
  assert.match(html, /Invite account/);
});

test("the users page takes the default password from its server page and never imports it itself", async () => {
  const { readFileSync } = await import("node:fs");
  assert.equal(typeof UsersPage, "function");
  assert.ok(!readFileSync("src/components/users-page.tsx", "utf8").includes("default-password"), "the client component gets it as a prop");
  assert.ok(!readFileSync("src/components/invite-form.tsx", "utf8").includes("default-password"));
  assert.ok(readFileSync("src/app/(app)/users/page.tsx", "utf8").includes("defaultPassword()"));
});
