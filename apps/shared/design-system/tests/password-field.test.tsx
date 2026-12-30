// Markup checks for PasswordField. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuthForm, PasswordForm } from "../src/components/auth";
import { Icon } from "../src/components/icons";
import { PasswordField } from "../src/components/password-field";

test("the field is masked by default, with only the show button", () => {
  const html = renderToStaticMarkup(createElement(PasswordField, { name: "password" }));
  assert.match(html, /type="password"/);
  assert.match(html, /aria-label="Show password" aria-pressed="false"/);
  assert.doesNotMatch(html, /Copy password|auth-password--copy|Regenerate password|auth-password--regenerate|field-help/);
});

test("defaultVisible shows the text and copyable adds the copy button before the show button", () => {
  const html = renderToStaticMarkup(createElement(PasswordField, { label: "Starting password", value: "Secret-1", readOnly: true, defaultVisible: true, copyable: true }));
  assert.match(html, /type="text"/);
  assert.match(html, /value="Secret-1"/);
  assert.match(html, /readOnly=""|readonly=""/);
  assert.match(html, /class="wizard-field auth-password auth-password--copy"/);
  assert.match(html, /aria-pressed="true"/);
  assert.ok(html.indexOf("Copy password") > -1 && html.indexOf("Copy password") < html.indexOf("Show password"));
});

test("onRegenerate adds the Regenerate button before Copy and Show, with the refresh icon; regenerateDisabled turns only that button off", () => {
  const props = { id: "pw", value: "Secret-1", readOnly: true, defaultVisible: true, copyable: true, onRegenerate: () => undefined };
  const html = renderToStaticMarkup(createElement(PasswordField, props));
  assert.match(html, /class="wizard-field auth-password auth-password--copy auth-password--regenerate"/);
  const [regenerate, copy, show] = ["Regenerate password", "Copy password", "Show password"].map(label => html.indexOf(`aria-label="${label}"`));
  assert.ok(regenerate > -1 && regenerate < copy && copy < show, "Regenerate, then Copy, then Show");
  const button = (markup: string, label: string) => new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(markup)![0];
  assert.match(button(html, "Regenerate password"), /type="button"/, "it never submits the form");
  assert.match(button(html, "Regenerate password"), /class="[^"]*auth-password-regenerate/);
  assert.doesNotMatch(button(html, "Regenerate password"), /disabled/);
  assert.equal(new RegExp(`<button[^>]*aria-label="Regenerate password"[^>]*>(<svg.*?</svg>)`).exec(html)![1], new RegExp(`(<svg.*?</svg>)`).exec(renderToStaticMarkup(createElement(Icon, { name: "refresh", size: 19 })))![1]);
  const busy = renderToStaticMarkup(createElement(PasswordField, { ...props, regenerateDisabled: true }));
  assert.match(button(busy, "Regenerate password"), /disabled=""/);
  for (const label of ["Copy password", "Show password"]) assert.doesNotMatch(button(busy, label), /disabled/, label);
  const alone = renderToStaticMarkup(createElement(PasswordField, { id: "pw", onRegenerate: () => undefined }));
  assert.match(alone, /class="wizard-field auth-password auth-password--regenerate"/, "Regenerate without Copy has its own class for the input's padding");
});

test("the three buttons each have their own place at the control's right edge, and the input leaves room for them", () => {
  const css = readFileSync(new URL("../src/styles/auth.css", import.meta.url), "utf8");
  assert.match(css, /\.auth-password__control \.auth-password-copy\.btn,\.auth-password__control \.auth-password-regenerate\.btn\{right:44px\}/, "second place: Copy, or Regenerate when there is no Copy");
  assert.match(css, /\.auth-password--copy \.auth-password__control \.auth-password-regenerate\.btn\{right:80px\}/, "third place: Regenerate beside Copy");
  assert.match(css, /\.auth-password--copy\.auth-password--regenerate \.auth-password__control input\{padding-right:124px\}/);
  assert.match(css, /\.auth-password-regenerate\.btn:disabled\{[^}]*cursor:not-allowed/);
});

test("help shows under the field and is tied to the input, before an error's id", () => {
  const html = renderToStaticMarkup(createElement(PasswordField, { id: "pw", help: "Give this password to the user." }));
  assert.match(html, /<input id="pw"[^>]* aria-describedby="pw-help"/);
  assert.match(html, /<p id="pw-help" class="field-help">Give this password to the user\.<\/p>/);
  assert.match(renderToStaticMarkup(createElement(PasswordField, { id: "pw", help: "Help.", error: "Too short." })), /aria-describedby="pw-help pw-error"/);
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
