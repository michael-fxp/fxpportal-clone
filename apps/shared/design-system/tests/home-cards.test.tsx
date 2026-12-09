// Markup checks for the live player's Home pieces (issue #229): status card dots, the gold action card, stat tiles. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActionCard, HomeGreeting, HomeSection, StatTile, StatTiles, StatusCard } from "../src/components/home-cards";

test("the status card shows the stage and one dot per stage, reached ones gold, filled bottom up", () => {
  const html = renderToStaticMarkup(createElement(StatusCard, { eyebrow: "Your status", title: "Being presented", meta: "Stage 2 of 5 · updated today", stage: 2, total: 5 }));
  assert.match(html, /<p class="ds-status-card__eyebrow">Your status<\/p><h2 class="ds-status-card__title ds-display">Being presented<\/h2><p class="ds-status-card__meta">Stage 2 of 5 · updated today<\/p>/);
  assert.match(html, /aria-label="Stage 2 of 5"/);
  assert.equal(html.match(/ds-status-card__dot"/g)?.length, 5);
  assert.equal(html.match(/data-reached="true"/g)?.length, 2);
  // The last two dots (stages 2 and 1, bottom up) are reached; stage 2 is current.
  assert.match(html, /<li class="ds-status-card__dot" data-reached="true" data-current="true"><\/li><li class="ds-status-card__dot" data-reached="true"><\/li><\/ol>/);
});

test("the action card has an eyebrow, a title and one action; without an action, no action row", () => {
  const html = renderToStaticMarkup(createElement(ActionCard, { eyebrow: "One thing today", title: "Add clips", action: createElement("a", { href: "/x", className: "ds-action-card__button" }, "Add clips") }));
  assert.match(html, /^<section class="ds-action-card" aria-label="One thing today"><p class="ds-action-card__eyebrow">One thing today<\/p><h2 class="ds-action-card__title ds-display">Add clips<\/h2><div class="ds-action-card__action"><a href="\/x"/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ActionCard, { eyebrow: "E", title: "T" })), /ds-action-card__action/);
});

test("a stat tile is a number over a label; with href it is a link", () => {
  assert.equal(renderToStaticMarkup(createElement(StatTile, { value: 39, label: "Days to the January window" })),
    '<div class="ds-stat-tile" data-tone="gold"><span class="ds-stat-tile__value">39</span><span class="ds-stat-tile__label">Days to the January window</span></div>');
  assert.match(renderToStaticMarkup(createElement(StatTile, { value: 3, label: "New opportunities that fit you", href: "/player/opportunities", tone: "ink" })),
    /^<a class="ds-stat-tile ds-stat-tile--link" href="\/player\/opportunities" data-tone="ink">/);
  assert.equal(renderToStaticMarkup(createElement(StatTiles, null, "x")), '<div class="ds-stat-tiles">x</div>');
});

test("the greeting and a home section", () => {
  assert.equal(renderToStaticMarkup(createElement(HomeGreeting, { greeting: "Good morning", name: "JORDAN" })),
    '<header class="ds-home-greeting"><p class="ds-home-greeting__line">Good morning</p><h1 class="ds-home-greeting__name ds-display">JORDAN</h1></header>');
  assert.match(renderToStaticMarkup(createElement(HomeSection, { title: "From the FXP network" }, "x")), /<h2 class="ds-home-section__title">From the FXP network<\/h2>x<\/section>/);
});

test("issue #502: the unlock card lists each missing item with its link, and renders nothing without items", async () => {
  const { UnlockCard } = await import("../src/components/home-cards");
  const html = renderToStaticMarkup(createElement(UnlockCard, { eyebrow: "To unlock Apply", items: [
    { title: "Approved CV", description: "Apply opens once your CV is approved.", href: "/player/home?step=cv", action: "Go to your CV", icon: "file-text" },
    { title: "Highlight video", href: "/player/home?step=video", action: "Go to your video" },
  ] }));
  assert.match(html, /^<section class="ds-unlock-card" aria-label="To unlock Apply"><h2 class="ds-unlock-card__eyebrow">To unlock Apply<\/h2><ul class="ds-unlock-card__list">/);
  assert.equal(html.match(/class="ds-unlock-card__item"/g)?.length, 2);
  assert.match(html, /<strong class="ds-unlock-card__title">Approved CV<\/strong><span class="ds-unlock-card__line">Apply opens once your CV is approved.<\/span>/);
  assert.match(html, /<a class="ds-unlock-card__action" href="\/player\/home\?step=video">Go to your video<svg/);
  assert.doesNotMatch(html.split("Highlight video")[1], /ds-unlock-card__line/, "no line when none is given");
  assert.equal(renderToStaticMarkup(createElement(UnlockCard, { eyebrow: "To unlock Apply", items: [] })), "");
  const readOnly = renderToStaticMarkup(createElement(UnlockCard, { eyebrow: "To unlock Apply", note: "Your membership is paused.", items: [{ title: "Approved CV", description: "Apply opens once your CV is approved." }] }));
  assert.match(readOnly, /<h2 class="ds-unlock-card__eyebrow">To unlock Apply<\/h2><p class="ds-unlock-card__note">Your membership is paused.<\/p>/, "the note says why");
  assert.doesNotMatch(readOnly, /<a /, "no href: no link");
});
