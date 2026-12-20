import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AcceptInvite from "../src/app/(auth)/accept-invite/page";
import ChangePassword from "../src/app/(auth)/change-password/page";
import ResetLink from "../src/app/(auth)/reset-password/link/page";
import Settings from "../src/app/(app)/settings/page";
import { ChangePasswordForm } from "../src/components/change-password-form";
import { InviteForm } from "../src/components/invite-form";
import { LoginForm } from "../src/components/login-form";
import { passwordRedirect } from "../src/server/password-redirect";
import { ResetPasswordForm } from "../src/components/reset-password-form";
import { SettingsPasswordForm } from "../src/components/settings-password-form";

/*
 * A submit before React hydrates (or with JavaScript off) is a plain browser submit. Without method="post" that is a GET, which puts the password in the
 * address, the history and the access logs. Every form with a password field posts, and the pages turn away an address that already holds one.
 */
// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

const element = React.createElement;
const forms: [string, React.ReactElement][] = [
  ["sign in", element(LoginForm)],
  ["first password", element(ChangePasswordForm)],
  ["settings", element(SettingsPasswordForm)],
  ["reset, new password", element(ResetPasswordForm, { linkToken: "made-up" })],
  ["accept invitation", element(ResetPasswordForm, { acceptInvite: true, linkToken: "made-up" })],
  ["reset, ask for a link", element(ResetPasswordForm, { linkToken: null })],
  ["invite", element(InviteForm, { defaultPassword: "made-up" })],
];

for (const [name, form] of forms) {
  test(`the ${name} form posts, so a submit before hydration keeps its fields out of the address`, () => {
    const tag = /<form\b[^>]*>/.exec(renderToStaticMarkup(form))?.[0] ?? "";
    assert.match(tag, /\smethod="post"/i, tag);
  });
}

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sources(path) : path.endsWith(".tsx") ? [path] : [];
  });
}

test("no component with a password field writes its own <form>: it uses PasswordForm or AuthForm, which always post", () => {
  const withPassword = sources("src").filter(path => /PasswordField|PasswordInput|type=(?:"password"|\{?["']password)|type:\s*"password"/.test(readFileSync(path, "utf8")));
  assert.ok(withPassword.length >= 5, "the scan still finds the password forms");
  for (const path of withPassword) {
    const source = readFileSync(path, "utf8");
    assert.doesNotMatch(source, /<form\b/, `${path} has a password field in a plain <form>`);
    assert.match(source, /<(PasswordForm|AuthForm)\b/, path);
  }
});

const VALUE = "Made-Up-Value-1";
/** Where the page redirects to for this query, or null when it renders. Next's redirect() throws an error whose digest holds the target. */
async function redirectTarget(page: (props: never) => unknown, searchParams: Record<string, string | string[]>) {
  try {
    await page({ searchParams: Promise.resolve(searchParams) } as never);
    return null;
  } catch (error) {
    const digest = String((error as { digest?: unknown }).digest ?? "");
    if (!digest.startsWith("NEXT_REDIRECT")) throw error;
    return digest.split(";")[2];
  }
}

const pages: [string, (props: never) => unknown, Record<string, string | string[]>, string][] = [
  ["/change-password", ChangePassword, { newPassword: VALUE, confirmPassword: VALUE }, "/change-password"],
  ["/settings", Settings, { newPassword: VALUE, confirmPassword: VALUE }, "/settings"],
  ["/reset-password (the reset link's page, /reset-password/link)", ResetLink, { password: VALUE, token: "made-up" }, "/reset-password?token=made-up"],
  ["/accept-invite", AcceptInvite, { password: VALUE }, "/accept-invite"],
];

for (const [name, page, query, expected] of pages) {
  test(`${name} redirects a password in the query to the same page without it`, async () => {
    const target = await redirectTarget(page, query);
    assert.equal(target, expected);
    assert.ok(!target?.includes(VALUE));
  });
}

/** Issue #660 (slice 6): /login and /reset-password are prerendered, so worker.ts redirects for them (src/server/password-redirect.ts). Where it sends the browser, or null. */
const workerTarget = (path: string, query: Record<string, string | string[]>) => {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) for (const item of [value].flat()) search.append(name, item);
  const response = passwordRedirect(new Request(`https://portal.example${path}${search.size ? `?${search}` : ""}`));
  if (response) assert.equal(response.status, 307);
  return response ? response.headers.get("location") : null;
};

const workerPages: [string, string, Record<string, string | string[]>, string][] = [
  ["/login", "/login", { email: "made-up@example.test", password: VALUE }, "/login"],
  ["/reset-password", "/reset-password", { password: VALUE, token: "made-up" }, "/reset-password?token=made-up"],
  ["any spelling of the name", "/login", { PassWord: VALUE, new_password: [VALUE, VALUE] }, "/login"],
];

for (const [name, path, query, expected] of workerPages) {
  test(`${name} redirects a password in the query to the same page without it (worker.ts)`, () => {
    const target = workerTarget(path, query);
    assert.equal(target, expected);
    assert.ok(!target?.includes(VALUE));
  });
}

test("a page with no password in the query does not redirect for it", async () => {
  assert.equal(workerTarget("/login", {}), null);
  assert.equal(workerTarget("/login", { email: "made-up@example.test" }), null);
  assert.equal(await redirectTarget(ResetLink, { token: "made-up" }), null);
});
