import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfirmProvider } from "@fxp/design-system";
import { UserDetail, UserDetailPending } from "../src/components/user-detail";

/*
 * The user detail page as markup (no browser here), in the two states that render before the account has loaded. The page has no header and no
 * Back to Users link; the breadcrumb is the way back.
 */
// tsx applies the portal's tsconfig (automatic JSX) only to files it includes, so the design-system sources it compiles from the workspace use the classic runtime and look up a global React.
Object.assign(globalThis, { React });
const html = (node: ReactNode) => renderToStaticMarkup(node as never);
const BACK = /Back to Users|back-link|page-title/;

test("while the account loads, the page shows the loading text and no back link", () => {
  const markup = html(createElement(ConfirmProvider, null, createElement(UserDetail, { id: "u1" })));
  assert.doesNotMatch(markup, BACK);
  assert.match(markup, /Loading user…/);
});

test("when the account could not be loaded, the error shows with no back link and no loading text", () => {
  const markup = html(createElement(UserDetailPending, { message: "Could not load this account." }));
  assert.doesNotMatch(markup, BACK);
  assert.match(markup, /Could not load this account\./);
  assert.doesNotMatch(markup, /Loading user/);
});
