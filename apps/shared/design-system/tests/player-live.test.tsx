// ds-allow-hardcode: a test file; the sizes here are assertions about the stylesheet, not styles.
// Screens 07 to 12 (FXP Portal proposal screens): the live player's frame and its pieces. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BackHeader, ClubHighlight, HomeHeader, HomeResultRow, MemberCard, OpportunityCard, PlayerShell, PlayerTabBar, UpgradeOffer } from "../src/components";

const theme = readFileSync(new URL("../src/styles/player-theme.css", import.meta.url), "utf8");
const shellCss = readFileSync(new URL("../src/styles/player-shell.css", import.meta.url), "utf8");

test("live frame: no centred top bar, journey tracker or hero above the page; the contacts card sits at the end of the page", () => {
  const html = renderToStaticMarkup(h(PlayerShell, { name: "Jordan Hale", live: true, actions: h("button", null, "Bell"), tracker: h("div", { className: "tracker" }), contacts: h("div", { className: "contacts" }), card: true }, h("p", null, "Page")));
  assert.match(html, /class="ds-player-shell ds-player-shell--contacts ds-player-shell--lean ds-player-shell--live"/);
  assert.ok(!html.includes("ds-player-shell__top"), "no top bar");
  assert.ok(!html.includes("tracker"), "no journey tracker");
  assert.ok(!html.includes("ds-player-shell__hero"), "no hero");
  assert.match(html, /<main id="main" class="ds-player-shell__main" tabindex="-1"><p>Page<\/p><div class="ds-player-shell__contacts ds-player-shell__contacts--end"><div class="contacts"><\/div><\/div><\/main>/);
});

test("onboarding frame unchanged: without `live` the top bar, tracker, hero and contacts above the page all stay", () => {
  const html = renderToStaticMarkup(h(PlayerShell, { name: "Jordan Hale", actions: h("button", null, "Bell"), tracker: h("div", { className: "tracker" }), contacts: h("div", { className: "contacts" }) }, h("p", null, "Page")));
  assert.ok(!html.includes("ds-player-shell--live"));
  assert.match(html, /<header class="ds-player-shell__top">[\s\S]*<div class="ds-player-shell__tracker"><div class="tracker"><\/div><\/div><section class="ds-player-shell__hero ds-glass-backdrop"[\s\S]*<div class="ds-player-shell__contacts"><div class="contacts"><\/div><\/div><main id="main" class="ds-player-shell__main" tabindex="-1"><p>Page<\/p><\/main>/);
});

test("the tab island keeps Messages and its unread badge", () => {
  const tabs = [{ label: "Home", href: "/player/home", icon: "home", current: true }, { label: "Market", href: "/player/market", icon: "globe" }, { label: "Opportunities", href: "/player/opportunities", icon: "opportunities" },
    { label: "Messages", href: "/player/messages", icon: "messages", badge: 3 }, { label: "Me", href: "/player/profile", icon: "user" }] as const;
  const html = renderToStaticMarkup(h(PlayerTabBar, { tabs }));
  assert.deepEqual([...html.matchAll(/<span>([A-Za-z]+)/g)].map(match => match[1]), ["Home", "Market", "Opportunities", "Messages", "Me"]);
  assert.match(html, /<a href="\/player\/messages" class="ds-player-tabs__tab"><span class="ds-player-tabs__icon"><svg[^>]*>[\s\S]*?<\/svg><span class="ds-player-tabs__badge" aria-hidden="true">3<\/span><\/span><span>Messages<span class="sr-only">, 3 unread<\/span><\/span><\/a>/);
  assert.match(shellCss, /--island-radius:24px;--island-tab-radius:18px;/);
});

test("08 Home: one header row with the logo, the greeting over the name and the actions on the right", () => {
  const html = renderToStaticMarkup(h(HomeHeader, { greeting: "Good morning", name: "JORDAN", actions: h("button", null, "Bell") }));
  assert.match(html, /<header class="ds-home-header"><span class="ds-home-header__logo"><img src="[^"]+" alt="FUTXPERFORM" class="brand-logo" width="46" height="46"\/><\/span><div class="ds-home-header__text"><p class="ds-home-header__greeting">Good morning<\/p><h1 class="ds-home-header__name ds-display">JORDAN<\/h1><\/div><div class="ds-home-header__actions"><button>Bell<\/button><\/div><\/header>$/);
  assert.ok(!renderToStaticMarkup(h(HomeHeader, { greeting: "Hi", name: "A" })).includes("ds-home-header__actions"), "no actions, no square");
  assert.match(renderToStaticMarkup(h(HomeResultRow, { title: "Sam R. · Signed", description: "Sweden · Semi pro" })), /<div class="ds-home-result"><span class="ds-home-result__tile" aria-hidden="true"><svg[\s\S]*<strong class="ds-home-result__title">Sam R. · Signed<\/strong><span class="ds-home-result__line">Sweden · Semi pro<\/span>/);
});

test("10 Opportunities: open, the title has its own line and the detail shares the next with the badge; closed, one row with View and a caret", () => {
  const open = renderToStaticMarkup(h(OpportunityCard, { title: "Sweden · Division 2", detail: "Striker · Trial", badge: h("span", null, "Strong fit") }));
  assert.match(open, /<header class="ds-opportunity-card__head"><h2 class="ds-opportunity-card__title ds-display">Sweden · Division 2<\/h2><div class="ds-opportunity-card__meta"><p class="ds-opportunity-card__detail">Striker · Trial<\/p><span>Strong fit<\/span><\/div><\/header>/);
  const closed = renderToStaticMarkup(h(OpportunityCard, { title: "Poland", detail: "Forward", open: false, onView: () => {} }));
  assert.match(closed, /<header class="ds-opportunity-card__head ds-opportunity-card__head--row"><div class="ds-opportunity-card__lines"><h2[^>]*>Poland<\/h2><p class="ds-opportunity-card__detail">Forward<\/p><\/div><button type="button" class="ds-opportunity-card__view" aria-label="View Poland">View<svg/);
});

test("#628 Opportunities: a closed card keeps its badge (Matched for you) beside View; the badges wrap inside the card instead of running off its edge", () => {
  const badge = h("span", { className: "ds-opportunity-badge" }, "Matched for you");
  const closed = renderToStaticMarkup(h(OpportunityCard, { title: "Poland", detail: "Forward", badge, open: false, onView: () => {} }));
  assert.match(closed, /<div class="ds-opportunity-card__lines"><h2[^>]*>Poland<\/h2><p class="ds-opportunity-card__detail">Forward<\/p><div class="ds-opportunity-card__tags"><span class="ds-opportunity-badge">Matched for you<\/span><\/div><\/div><button type="button" class="ds-opportunity-card__view"/);
  const waiting = renderToStaticMarkup(h(OpportunityCard, { title: "Poland", badge, open: false }));
  assert.match(waiting, /<div class="ds-opportunity-card__tags">/, "a card with no View button shows its badge too");
  assert.ok(!waiting.includes("ds-opportunity-card__view"));
  assert.ok(!renderToStaticMarkup(h(OpportunityCard, { title: "Poland", open: false, onView: () => {} })).includes("ds-opportunity-card__tags"), "no badge, no tags line");
  const base = readFileSync(new URL("../src/styles/opportunities.css", import.meta.url), "utf8");
  assert.match(base, /\.ds-opportunity-card__meta\{[^}]*flex-wrap:wrap/, "detail and badges wrap");
  assert.match(base, /\.ds-opportunity-card__tags\{[^}]*flex-wrap:wrap/);
  assert.doesNotMatch(base, /\.ds-opportunity-badge\{[^}]*white-space:nowrap/, "a long badge may wrap inside the card");
  assert.match(theme, /\.ds-opportunity-card__meta\{[^}]*flex-wrap:wrap/, "the live frame wraps too");
});

test("#489 Opportunities: the optional note sits under the detail line, open and closed; no note, no line", () => {
  const open = renderToStaticMarkup(h(OpportunityCard, { title: "Sweden", detail: "Striker · Trial", note: "Salary: €1,500–2,000 / month" }));
  assert.match(open, /<p class="ds-opportunity-card__detail">Striker · Trial<\/p><\/div><p class="ds-opportunity-card__note">Salary: €1,500–2,000 \/ month<\/p><\/header>/);
  const closed = renderToStaticMarkup(h(OpportunityCard, { title: "Poland", detail: "Forward", note: "Salary: €900", open: false, onView: () => {} }));
  assert.match(closed, /<p class="ds-opportunity-card__detail">Forward<\/p><p class="ds-opportunity-card__note">Salary: €900<\/p><\/div><button/);
  assert.ok(!renderToStaticMarkup(h(OpportunityCard, { title: "Spain", detail: "Winger" })).includes("ds-opportunity-card__note"));
  assert.match(theme, /\.ds-player-shell--live\[data-theme\] \.ds-opportunity-card__note\{font-size:13px;line-height:1\.4;color:var\(--ink\)\}/);
});

test("#482 Opportunities: labelled facts (Perks, Requirements) sit under the chips when open; closed or none, no list", () => {
  const facts = [{ label: "Perks", text: "Housing and car" }, { label: "Requirements", text: "Video and CV" }];
  const open = renderToStaticMarkup(h(OpportunityCard, { title: "Sweden", detail: "Striker", chips: ["Any passport"], facts }));
  assert.match(open, /<\/ul><dl class="ds-opportunity-card__facts"><div class="ds-opportunity-card__fact"><dt>Perks<\/dt><dd>Housing and car<\/dd><\/div><div class="ds-opportunity-card__fact"><dt>Requirements<\/dt><dd>Video and CV<\/dd><\/div><\/dl>/);
  assert.ok(!renderToStaticMarkup(h(OpportunityCard, { title: "Poland", facts, open: false, onView: () => {} })).includes("ds-opportunity-card__facts"));
  assert.ok(!renderToStaticMarkup(h(OpportunityCard, { title: "Spain" })).includes("ds-opportunity-card__facts"));
  assert.match(theme, /\.ds-player-shell--live\[data-theme\] \.ds-opportunity-card__fact dd\{font-size:13px;line-height:1\.4\}/);
});

test("11 Profile: the highlights preview has a brushed play button (a link to the video) or a quiet mark with the waiting line; a file still plays in place", () => {
  assert.match(renderToStaticMarkup(h(ClubHighlight, { variant: "preview", href: "https://youtu.be/a", emptyText: "x" })), /<section class="ds-club-highlight ds-club-highlight--preview" aria-label="Highlights"><a class="ds-club-highlight__play" href="https:\/\/youtu.be\/a" target="_blank" rel="noopener noreferrer"><svg[\s\S]*<span class="sr-only">Watch highlights<\/span><\/a><h3 class="ds-club-highlight__title">/);
  assert.match(renderToStaticMarkup(h(ClubHighlight, { variant: "preview", emptyText: "Not ready" })), /<span class="ds-club-highlight__play" data-empty="" aria-hidden="true">[\s\S]*<p class="ds-club-highlight__empty">Not ready<\/p>/);
  assert.match(renderToStaticMarkup(h(ClubHighlight, { variant: "preview", src: "/v.mp4", emptyText: "x" })), /<video class="ds-club-highlight__video" src="\/v.mp4"/);
});

test("12 Membership: the back header, the Black Card's logo row and the two-window progression", () => {
  assert.match(renderToStaticMarkup(h(BackHeader, { href: "/player/profile", backLabel: "Back to Me", eyebrow: "Membership" })), /^<header class="ds-back-header"><a class="ds-back-header__back" href="\/player\/profile" aria-label="Back to Me"><svg[\s\S]*<\/a><p class="ds-back-header__eyebrow">Membership<\/p><\/header>$/);
  assert.match(renderToStaticMarkup(h(MemberCard, { logo: true, eyebrow: "Pathway", name: "Jordan Hale", number: "FXP-1", since: "Since Nov 2026" })), /<div class="ds-member-card__face" data-logo=""><div class="ds-member-card__top"><span class="ds-member-card__logo"><img[^>]*alt=""[^>]*\/><\/span><p class="ds-member-card__eyebrow">Pathway<\/p><\/div><h1 class="ds-member-card__name ds-display">Jordan Hale<\/h1>/);
  const offer = renderToStaticMarkup(h(UpgradeOffer, { title: "Upgrade", offerTitle: "Add window 2", price: "€900", action: h("button", null, "Go"), progression: { now: { label: "Winter 2027", title: "Window 1" }, next: { label: "Next window", title: "Step up" } } }));
  assert.match(offer, /<div class="ds-upgrade__progression"><div class="ds-upgrade__window"><span class="ds-upgrade__window-label">Winter 2027<\/span><strong class="ds-upgrade__window-title ds-display">Window 1<\/strong><\/div><svg[\s\S]*?<\/svg><div class="ds-upgrade__window" data-next=""><span class="ds-upgrade__window-label">Next window<\/span>/);
  assert.ok(!renderToStaticMarkup(h(UpgradeOffer, { title: "Upgrade", offerTitle: "Add", price: "€1", action: null })).includes("ds-upgrade__progression"), "no progression unless given");
});

test("the live recipe: 6px corners, Geist Mono 11px eyebrows at .18em, Geist 800 display at -.035em, all scoped to the live frame", () => {
  assert.match(shellCss, /--card-radius:6px;/);
  const live = theme.slice(theme.indexOf("/* live:start"), theme.indexOf("/* live:end */"));
  assert.ok(live.length > 1000, "the live block is there");
  assert.match(live, /\.ds-back-header__eyebrow\)\{font-family:"Geist Mono",var\(--font-mono\);font-size:11px;font-weight:500;letter-spacing:\.18em/);
  assert.match(live, /\.ds-display\{font-weight:800;letter-spacing:-\.035em;text-transform:uppercase\}/);
  for (const line of live.split("\n").filter(line => /^[.:@a-z]/.test(line) && !line.startsWith("@media"))) assert.ok(/^\.ds-player-shell(\.ds-player-shell--live)?\[data-theme\] /.test(line), `scoped to the player frame: ${line.slice(0, 80)}`);
});
