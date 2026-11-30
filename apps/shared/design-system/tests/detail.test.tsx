// Markup checks for the detail-page pieces of plan 0068: DetailHeader, Timeline and the underline Tabs. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DetailHeader, DetailHeaderContact, DetailHeaderMeta } from "../src/components/detail-header";
import { Timeline } from "../src/components/timeline";
import { Tabs } from "../src/components/navigation";

const html = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node);

test("DetailHeader: back link, initials avatar, the title as the page heading, one paragraph per meta line, badges and actions", () => {
  const markup = html(createElement(DetailHeader, {
    title: "James T.", back: createElement("a", { href: "/players" }, "Back to Players"),
    meta: [createElement(Fragment, null, createElement(DetailHeaderMeta, null, "ST"), createElement(DetailHeaderMeta, null, "Age 24")), "Non-EU"],
    badges: createElement("span", null, "Active"), actions: createElement("button", { type: "button", disabled: true }, "Edit"),
  }));
  assert.match(markup, /^<header class="ds-detail-header" aria-labelledby="([^"]+)">/);
  const id = markup.match(/aria-labelledby="([^"]+)"/)![1];
  assert.match(markup, new RegExp(`<h1 id="${id}" class="ds-detail-header__title">James T\\.</h1>`), "the header is named by its title");
  assert.match(markup, /<div class="ds-detail-header__back"><a href="\/players">Back to Players<\/a><\/div>/);
  assert.match(markup, /role="img" aria-label="James T\.">JT<\/span>/, "initials without a photo");
  assert.equal(markup.split('class="ds-detail-header__meta"').length - 1, 2);
  assert.equal(markup.split('class="ds-detail-header__part"').length - 1, 2);
  assert.ok(markup.indexOf("Back to Players") < markup.indexOf("James T.") && markup.indexOf("James T.") < markup.indexOf("Active") && markup.indexOf("Active") < markup.indexOf("Edit"));
});

test("DetailHeader leaves out the slots it is not given", () => {
  const markup = html(createElement(DetailHeader, { title: "Ada" }));
  for (const part of ["__back", "__meta", "__badges", "__actions"]) assert.ok(!markup.includes(`ds-detail-header${part}`), part);
});

test("DetailHeader's title is an h1 unless asked for an h2, for a page that has its own h1 (plan 0080)", () => {
  assert.match(html(createElement(DetailHeader, { title: "Ada" })), /<h1 id="[^"]+" class="ds-detail-header__title">Ada<\/h1>/);
  const h2 = html(createElement(DetailHeader, { title: "Ada", titleAs: "h2" }));
  assert.match(h2, /<h2 id="[^"]+" class="ds-detail-header__title">Ada<\/h2>/);
  assert.doesNotMatch(h2, /<h1/);
});

test("DetailHeaderContact: an icon and the value per part, labels for screen readers only, the phone as a figure, empty parts left out (plan 0080)", () => {
  const both = html(createElement(DetailHeaderContact, { email: "ada@example.test", phone: "+1 202 555 0143" }));
  assert.match(both, /<svg[^>]*aria-hidden="true"[^>]*>.*?<\/svg><span class="sr-only">Email: <\/span><span class="ds-detail-header__value">ada@example\.test<\/span>/);
  assert.match(both, /<span class="sr-only">WhatsApp: <\/span><span class="ds-detail-header__value"><span class="fxp-figure">\+1 202 555 0143<\/span><\/span>/);
  assert.equal(both.split('class="ds-detail-header__part"').length - 1, 2);
  const email = html(createElement(DetailHeaderContact, { email: "ada@example.test", phone: "" }));
  assert.ok(email.includes("Email: ") && !email.includes("WhatsApp"));
  const phone = html(createElement(DetailHeaderContact, { email: "", phone: "+1 202 555 0143" }));
  assert.ok(phone.includes("WhatsApp: ") && !phone.includes("Email"));
  assert.equal(html(createElement(DetailHeaderContact, {})), "");
});

test("Timeline: an ordered list in the order given, each row with a decorative dot, the date, the text and the relative time", () => {
  const markup = html(createElement(Timeline, { label: "Recent activity", items: [
    { id: "b", title: "Payment verified", date: "Sep 14, 2026", dateTime: "2026-09-14T08:00:00.000Z", time: "2h ago", tone: "success" },
    { id: "a", title: "Registration submitted", date: "Sep 05, 2026" },
  ] }));
  assert.match(markup, /^<ol class="ds-timeline" aria-label="Recent activity">/);
  assert.match(markup, /<li class="ds-timeline__item ds-timeline__item--success"><span class="ds-timeline__dot" aria-hidden="true"><\/span><time class="ds-timeline__date" dateTime="2026-09-14T08:00:00.000Z">Sep 14, 2026<\/time><span class="ds-timeline__title">Payment verified<\/span><span class="ds-timeline__time">2h ago<\/span><\/li>/);
  assert.match(markup, /ds-timeline__item--neutral/, "no tone is neutral");
  assert.ok(markup.indexOf("Payment verified") < markup.indexOf("Registration submitted"));
  assert.equal(markup.split("ds-timeline__time").length - 1, 1, "no empty time");
});

test("Timeline: a dateTitle becomes the date's hover text, and the date may wrap inside its column (no nowrap)", async () => {
  const markup = html(createElement(Timeline, { items: [{ id: "a", title: "Note", date: "24/11/2026, 05:58", dateTime: "2026-11-24T05:58:00.000Z", dateTitle: "November 24, 2026 at 5:58 AM" }] }));
  assert.match(markup, /<time class="ds-timeline__date" dateTime="2026-11-24T05:58:00.000Z" title="November 24, 2026 at 5:58 AM">24\/11\/2026, 05:58<\/time>/);
  const { readFile } = await import("node:fs/promises");
  const css = await readFile(new URL("../src/styles/detail.css", import.meta.url), "utf8");
  const rule = /\.ds-timeline__date\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.ok(rule.includes("min-width:0") && rule.includes("overflow-wrap") && !rule.includes("nowrap"), rule);
});

test("Timeline: an actor shows as a line under the title and an href makes the title a link (issue #275); neither by default", () => {
  const markup = html(createElement(Timeline, { items: [{ id: "a", title: "CV moved to Approved", date: "18/11/2026 20:30", actor: "Kim Admin", href: "/cv-review/c1" }, { id: "b", title: "Paused", date: "18/11/2026 20:00" }] }));
  assert.match(markup, /<span class="ds-timeline__title"><a href="\/cv-review\/c1">CV moved to Approved<\/a><span class="ds-timeline__actor">Kim Admin<\/span><\/span>/);
  assert.match(markup, /<span class="ds-timeline__title">Paused<\/span>/, "no link and no actor line without them");
});

test("Timeline without items shows the empty text instead of an empty list", () => {
  assert.equal(html(createElement(Timeline, { items: [] })), '<p class="ds-timeline-empty">No recent activity.</p>');
  assert.equal(html(createElement(Timeline, { items: [], empty: "Nothing yet." })), '<p class="ds-timeline-empty">Nothing yet.</p>');
});

test("Tabs: the underline variant adds its class, the default stays the pill strip", () => {
  const tabs = [{ label: "Overview", value: "overview" }, { label: "Assets", value: "assets" }];
  assert.match(html(createElement(Tabs, { tabs, active: "assets", variant: "underline" })), /^<div class="tabs tabs--underline" role="tablist"/);
  assert.match(html(createElement(Tabs, { tabs, active: "assets" })), /^<div class="tabs" role="tablist"/);
});

test("Tabs: a count shows after the label and is in the accessible name (issue #153)", () => {
  const tabs = [{ label: "All", value: "all", count: 12, countLabel: "12 players" }, { label: "Active", value: "active", count: 0 }, { label: "Paused", value: "paused" }];
  const markup = html(createElement(Tabs, { tabs, active: "all" }));
  assert.match(markup, /aria-label="All, 12 players">All<span class="tab__count" aria-hidden="true">12<\/span><\/button>/);
  assert.match(markup, /aria-label="Active, 0">Active<span class="tab__count" aria-hidden="true">0<\/span>/, "zero is a count too");
  assert.match(markup, /aria-selected="false"[^>]*>Paused<\/button>/, "no count, no name override");
  assert.doesNotMatch(markup, /aria-label="Paused/);
});

test("detail.css is in the bundle, the header band uses tokens with a dark value, and the underline strip scrolls sideways", () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles");
  const css = fs.readFileSync(path.join(dir, "detail.css"), "utf8");
  assert.match(fs.readFileSync(path.join(dir, "index.css"), "utf8"), /@import "\.\/detail\.css";/);
  assert.match(css, /\[data-theme=dark\]\{--hero-bg:/);
  assert.match(css, /\.ds-detail-header\{[^}]*background:var\(--hero-bg\)/);
  assert.match(css, /\.tabs\.tabs--underline\{[^}]*overflow-x:auto/);
});

test("the header's actions sit next to the name, vertically centred, not pushed to the far right; under the narrow breakpoint they stack full width (plan 0088)", () => {
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles/detail.css"), "utf8");
  const actions = /\.ds-detail-header__actions\{([^}]*)\}/.exec(css)?.[1] ?? "", identity = /\.ds-detail-header__identity\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(actions, /align-self:center/);
  assert.doesNotMatch(actions, /margin-left:auto|align-self:flex-start/);
  assert.match(identity, /flex:0 1 auto/, "the identity does not grow, so the actions follow it");
  assert.match(css, /@media\(max-width:640px\)\{[\s\S]*\.ds-detail-header__actions\{width:100%;margin-left:0/);
});

test("a wrapped band line starts with no divider and no indent: the space is a column gap, the divider sits in it and the meta line clips what falls left of it (plan 0080)", () => {
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles/detail.css"), "utf8");
  const meta = /\.ds-detail-header__meta\{([^}]*)\}/.exec(css)?.[1] ?? "", divider = /\.ds-detail-header__part\+\.ds-detail-header__part::before\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(meta, /gap:4px 25px/, "the same 25px between two parts as before, but only on a shared line");
  assert.match(meta, /clip-path:inset\([^)]*-6px\)/, "a divider at the start of a line is cut off");
  assert.match(divider, /position:absolute/, "the divider takes no room in its part");
  assert.match(divider, /left:-13px/, "outside its part, in the gap, 13px before the text as before");
  assert.doesNotMatch(divider, /margin/, "a margin would come along to the new line as an indent");
  assert.doesNotMatch(css, /__part--contact\{|__part--contact::before/, "no case for one part type");
});
