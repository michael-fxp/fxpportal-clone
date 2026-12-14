import { readFileSync } from "node:fs";
// Markup checks for the sidebar group, plain and collapsible. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppShell, SidebarGroup, SidebarGroupToggle, SidebarToggle, closedBadgeTotal } from "../src/components/app-shell";
import type { SidebarGroupData } from "../src/components/app-shell";

test("a nested item carries the nested class, also when disabled, and other items do not", () => {
  const html = renderToStaticMarkup(createElement(SidebarGroup, { group: { items: [{ label: "Parent", icon: "players", href: "/p" }, { label: "Child", icon: "user-plus", href: "/c", nested: true }, { label: "Later", icon: "assets", nested: true, disabled: true, hint: "Soon" }] } }));
  assert.equal(html.match(/app-nav-item--nested/g)?.length, 2);
  assert.match(html, /class="app-nav-item" href="\/p"|href="\/p" class="app-nav-item"/);
  assert.match(html, /app-nav-item app-nav-item--nested is-disabled/);
});

test("a pinned group is marked whether it is plain or collapsible", () => {
  const list: SidebarGroupData["items"] = [{ label: "Settings", icon: "settings", href: "/settings" }];
  assert.match(renderToStaticMarkup(createElement(SidebarGroup, { group: { pinned: true, items: list } })), /^<div class="app-nav-group app-nav-group--pinned">/);
  assert.match(renderToStaticMarkup(createElement(SidebarGroup, { group: { pinned: true, collapsible: true, title: "More", items: list } })), /^<div class="app-nav-group app-nav-group--collapsible app-nav-group--pinned" data-state="open">/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(SidebarGroup, { group: { items: list } })), /pinned/);
});

test("the brand row has the collapse button, named for what it will do", () => {
  const shell = (defaultCollapsed: boolean) => renderToStaticMarkup(createElement(AppShell, { brand: "FXP", pathname: "/", defaultCollapsed, sidebar: null, children: null }));
  assert.match(shell(false), /app-sidebar__collapse" aria-label="Collapse sidebar" aria-controls="app-sidebar" aria-expanded="true"/);
  assert.match(shell(true), /app-sidebar__collapse" aria-label="Expand sidebar" aria-controls="app-sidebar" aria-expanded="false"/);
});

test("the navbar toggle opens the drawer", () => {
  assert.match(renderToStaticMarkup(createElement(SidebarToggle)), /class="app-icon-button app-sidebar-toggle" aria-label="Open menu"/);
});

const items: SidebarGroupData["items"] = [{ label: "Dashboard", icon: "briefcase", href: "/closers" }, { label: "My Players", icon: "players", href: "/closers/players" }];
const render = (group: SidebarGroupData, current?: string) => renderToStaticMarkup(createElement(SidebarGroup, { group, current }));

test("a plain group has a title and its items directly under it, with no toggle", () => {
  const html = render({ title: "Administration", items });
  assert.match(html, /<div class="app-nav-title app-sidebar__label"><span>Administration<\/span><\/div>/);
  assert.doesNotMatch(html, /app-nav-toggle|app-nav-sub|aria-expanded/);
});

test("a collapsible group has a toggle button that controls an indented list, open to start with", () => {
  const html = render({ title: "Closers", collapsible: true, items }, "/closers");
  assert.match(html, /<button type="button" class="app-nav-title app-nav-toggle app-sidebar__label" aria-expanded="true" aria-controls="([^"]+)" data-state="open">/);
  const controls = /aria-controls="([^"]+)"/.exec(html)?.[1];
  assert.match(html, new RegExp(`<div data-state="open" id="${controls}" class="app-nav-sub">`), "the list is the element the toggle controls");
  assert.doesNotMatch(html, /\shidden(=|>)/, "open: the list is not hidden");
  assert.match(html, /aria-current="page"[^>]*>[\s\S]*?Dashboard/, "the current item is marked inside the list");
});

test("collapsible without a title is a plain group, since there is nothing to click", () => {
  const html = render({ collapsible: true, items });
  assert.doesNotMatch(html, /app-nav-toggle/);
});

// The open state is client state, so the closed toggle is rendered through its presentational piece.
const counted: SidebarGroupData["items"] = [...items, { label: "Player Approvals", icon: "check-circle", href: "/player-approvals", badge: 3 }, { label: "Review", icon: "players", href: "/review", badge: 4 }, { label: "Messages", icon: "messages", badge: "Soon", disabled: true }];
const toggle = (list: SidebarGroupData["items"], open: boolean) => renderToStaticMarkup(createElement(SidebarGroupToggle, { title: "Closers", items: list, open, controls: "sub", onToggle: () => {} }));

test("closed: the toggle shows the total of its items' numeric badges, and stays a button that is not expanded", () => {
  const html = toggle(counted, false);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /<span>Closers<\/span><span class="app-badge app-nav-toggle__badge">7<\/span><svg/, "3 + 4, between the title and the chevron, so the button's name is Closers 7");
});

test("open: the count sits on the item only, not on the toggle", () => {
  const html = toggle(counted, true);
  assert.match(html, /aria-expanded="true"/);
  assert.doesNotMatch(html, /app-badge/);
  const group = render({ title: "Closers", collapsible: true, items: counted }, "/closers");
  assert.equal(group.match(/app-badge/g)?.length, 3, "open group: only the three items carry a badge (3, 4 and Soon), the toggle none");
  assert.match(group, /<span class="app-badge">3<\/span>/);
});

test("text badges such as Soon are ignored, and no badge or a zero total shows nothing", () => {
  assert.equal(closedBadgeTotal(counted), 7);
  assert.equal(closedBadgeTotal([{ label: "Messages", icon: "messages", badge: "Soon" }]), 0);
  assert.equal(closedBadgeTotal(items), 0);
  assert.equal(closedBadgeTotal([{ label: "A", icon: "players", badge: 0 }]), 0);
  assert.doesNotMatch(toggle([{ label: "Messages", icon: "messages", badge: "Soon" }], false), /app-badge/);
  assert.doesNotMatch(toggle(items, false), /app-badge/);
  assert.doesNotMatch(toggle([{ label: "A", icon: "players", badge: 0 }], false), /app-badge/, "zero is not shown");
});

test("AppShell inset: the page area becomes a card beside the sidebar on wide screens only", () => {
  const html = renderToStaticMarkup(createElement(AppShell, { brand: "FXP", pathname: "/", inset: true, sidebar: null, children: null }));
  assert.match(html, /<div class="app-shell app-shell--inset">/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(AppShell, { brand: "FXP", pathname: "/", sidebar: null, children: null })), /app-shell--inset/);
  const css = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
  assert.match(css, /@media\(min-width:901px\)\{\n \.app-shell\.app-shell--inset\{background:var\(--sidebar\)\}/);
  assert.match(css, /\.app-shell--inset \.app-main\{[^}]*border-radius:16px/);
});

test("issue #537: a loading badge holds its place with a badge-sized skeleton, and the count replaces it", () => {
  const loading = render({ items: [{ label: "Approvals", icon: "players", href: "/approvals", badge: 4, badgeLoading: true }] });
  assert.match(loading, /class="ds-skeleton-shape app-badge-skeleton" data-variant="block" style="width:20px;height:18px"/);
  assert.match(loading, /aria-hidden="true"/);
  assert.doesNotMatch(loading, /class="app-badge">4</);
  assert.match(render({ items: [{ label: "Approvals", icon: "players", href: "/approvals", badge: 4 }] }), /class="app-badge">4</);
});
