import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BackToUsers, UserDetail, UserDetailPending } from "../src/components/user-detail";

/*
 * Plan 0062, the Back to Users link on the user detail page as markup (no browser here): the link itself, and the two states that render before the account has
 * loaded (loading, and "could not be loaded"). The loaded page puts the same BackToUsers above the card; the browser check in the PR covers it.
 */
// tsx applies the portal's tsconfig (automatic JSX) only to files it includes, so the design-system sources it compiles from the workspace use the classic runtime and look up a global React.
Object.assign(globalThis, { React });
const html = (node: ReactNode) => renderToStaticMarkup(node as never);
const BACK = /<a class="back-link" href="\/users">.*Back to Users<\/a>/;

test("the back link goes to /users (not browser history), has the left icon and sits in the page title like the other detail pages", () => {
  const markup = html(createElement(BackToUsers));
  assert.match(markup, /^<div class="page-title"><a class="back-link" href="\/users"><svg[^>]*aria-hidden="true"/);
  assert.match(markup, BACK);
  assert.equal(markup.match(/href="/g)?.length, 1);
});

test("while the account loads, the page already has the back link", () => {
  const markup = html(createElement(UserDetail, { id: "u1" }));
  assert.match(markup, BACK);
  assert.match(markup, /Loading user…/);
});

test("when the account could not be loaded, the back link shows with the error and no loading text", () => {
  const markup = html(createElement(UserDetailPending, { message: "Could not load this account." }));
  assert.match(markup, BACK);
  assert.match(markup, /Could not load this account\./);
  assert.doesNotMatch(markup, /Loading user/);
});
