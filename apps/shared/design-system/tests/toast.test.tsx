// Markup checks for Toast, ToastProvider and the toast timing. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Toast, ToastProvider, toastLife, useToast } from "../src/components/toast";

test("a success toast has the filled check icon, the text and no alert role", () => {
  const html = renderToStaticMarkup(createElement(Toast, null, "Done"));
  assert.match(html, /^<div class="ds-toast ds-toast--md ds-toast--success">/);
  assert.match(html, /<svg[^>]*class="ds-toast__icon"[^>]*aria-hidden="true"/);
  assert.match(html, /<span class="ds-toast__text">Done<\/span>/);
  assert.doesNotMatch(html, /role=/);
});

test("an error toast is an alert with the warning icon", () => {
  const html = renderToStaticMarkup(createElement(Toast, { tone: "error" }, "Something Wrong"));
  assert.match(html, /class="ds-toast ds-toast--md ds-toast--error" role="alert"/);
  assert.match(html, /Something Wrong/);
  assert.notEqual(html, renderToStaticMarkup(createElement(Toast, null, "Something Wrong")), "the icon differs from the success one");
});

test("the small size is a class and shrinks the icon", () => {
  const small = renderToStaticMarkup(createElement(Toast, { size: "sm" }, "Done"));
  assert.match(small, /ds-toast--sm/);
  assert.match(small, /width="18"/);
  assert.match(renderToStaticMarkup(createElement(Toast, null, "Done")), /width="24"/);
});

test("the provider renders its children and an empty polite live region", () => {
  const html = renderToStaticMarkup(createElement(ToastProvider, null, createElement("p", null, "page")));
  assert.equal(html, '<p>page</p><div class="ds-toast-region" aria-live="polite"></div>');
});

test("a toast stays 2.5 s, an error 4 s, and a given duration wins", () => {
  assert.equal(toastLife(), 2500);
  assert.equal(toastLife("success"), 2500);
  assert.equal(toastLife("error"), 4000);
  assert.equal(toastLife("error", 1000), 1000);
});

test("useToast without a provider says what is missing", () => {
  const Probe = () => { useToast(); return null; };
  assert.throws(() => renderToStaticMarkup(createElement(Probe)), /ToastProvider/);
});

test("an info toast (issue #139) has the bell, a polite announcement (no alert role) and the longer life", () => {
  const html = renderToStaticMarkup(createElement(Toast, { tone: "info" }, "Your video is ready for review"));
  assert.match(html, /class="ds-toast ds-toast--md ds-toast--info"/);
  assert.doesNotMatch(html, /role=/);
  assert.notEqual(html, renderToStaticMarkup(createElement(Toast, null, "Your video is ready for review")), "the bell, not the check");
  assert.equal(toastLife("info"), 4000);
});
