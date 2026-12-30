// Markup checks for PasswordField. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuthForm, PasswordForm } from "../src/components/auth";
import { PasswordField } from "../src/components/password-field";

test("the field is masked by default, with only the show button", () => {
  const html = renderToStaticMarkup(createElement(PasswordField, { name: "password" }));
  assert.match(html, /type="password"/);
  assert.match(html, /aria-label="Show password" aria-pressed="false"/);
  assert.doesNotMatch(html, /Copy password|auth-password--copy/);
});

test("defaultVisible shows the text and copyable adds the copy button before the show button", () => {
  const html = renderToStaticMarkup(createElement(PasswordField, { label: "Default password", value: "Secret-1", readOnly: true, defaultVisible: true, copyable: true }));
  assert.match(html, /type="text"/);
  assert.match(html, /value="Secret-1"/);
  assert.match(html, /readOnly=""|readonly=""/);
  assert.match(html, /class="wizard-field auth-password auth-password--copy"/);
  assert.match(html, /aria-pressed="true"/);
  assert.ok(html.indexOf("Copy password") > -1 && html.indexOf("Copy password") < html.indexOf("Show password"));
});

test("PasswordForm and AuthForm always post, even if a caller slips in another method", () => {
  for (const form of [PasswordForm, AuthForm]) {
    assert.match(renderToStaticMarkup(createElement(form)), /<form[^>]* method="post"/);
    assert.match(renderToStaticMarkup(createElement(form, { method: "get" } as never)), /<form[^>]* method="post"/);
  }
});

test("aside sits at the label's end, and an error is tied to the input (aria-invalid, aria-describedby) and announced", () => {
  const html = renderToStaticMarkup(createElement(PasswordField, { id: "pw", name: "password", aside: createElement("a", { href: "/reset-password" }, "Forgot password?"), error: "Enter your password." }));
  assert.match(html, /<div class="wizard-field__head auth-field-row"><label for="pw">Password<\/label><a href="\/reset-password">Forgot password\?<\/a><\/div>/);
  assert.match(html, /<input id="pw" type="password"[^>]* aria-invalid="true" aria-describedby="pw-error"/);
  assert.match(html, /<p id="pw-error" class="field-error" role="alert">Enter your password\.<\/p>/);
  const clean = renderToStaticMarkup(createElement(PasswordField, { id: "pw", name: "password" }));
  assert.doesNotMatch(clean, /aria-invalid|aria-describedby|field-error/);
});

test("a caller's aria-describedby is kept next to the error's", () => {
  const html = renderToStaticMarkup(createElement(PasswordField, { id: "pw", "aria-describedby": "hint", error: "Too short." }));
  assert.match(html, /aria-describedby="hint pw-error"/);
});
