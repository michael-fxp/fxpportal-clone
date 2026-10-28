// Markup checks for the sidebar group, plain and collapsible. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SidebarGroup } from "../src/components/app-shell";
import type { SidebarGroupData } from "../src/components/app-shell";

const items: SidebarGroupData["items"] = [{ label: "Dashboard", icon: "briefcase", href: "/closers" }, { label: "My Players", icon: "players", href: "/closers/players" }];
const render = (group: SidebarGroupData, current?: string) => renderToStaticMarkup(createElement(SidebarGroup, { group, current }));

test("a plain group has a title and its items directly under it, with no toggle", () => {
  const html = render({ title: "Administration", items });
  assert.match(html, /<div class="app-nav-title app-sidebar__label"><span>Administration<\/span><\/div>/);
  assert.doesNotMatch(html, /app-nav-toggle|app-nav-sub|aria-expanded/);
});

test("a collapsible group has a toggle button that controls an indented list, open to start with", () => {
  const html = render({ title: "Closers", collapsible: true, items }, "/closers");
  assert.match(html, /<button type="button" class="app-nav-title app-nav-toggle app-sidebar__label" aria-expanded="true" aria-controls="([^"]+)">/);
  const controls = /aria-controls="([^"]+)"/.exec(html)?.[1];
  assert.match(html, new RegExp(`<div id="${controls}" class="app-nav-sub">`), "the list is the element the toggle controls");
  assert.doesNotMatch(html, /\shidden(=|>)/, "open: the list is not hidden");
  assert.match(html, /aria-current="page"[^>]*>[\s\S]*?Dashboard/, "the current item is marked inside the list");
});

test("collapsible without a title is a plain group, since there is nothing to click", () => {
  const html = render({ collapsible: true, items });
  assert.doesNotMatch(html, /app-nav-toggle/);
});
