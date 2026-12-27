// Markup checks for the live player's Market pieces (issue #230): the stage timeline with dates and "Now", market cards, club feedback cards. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FeedbackCard, MarketCard, MarketCards, MarketHeader, StageTimeline, feedbackActionClass } from "../src/components/market";

test("the timeline shows every stage: reached ones with their date, the current one with Now, future ones without a date", () => {
  const html = renderToStaticMarkup(createElement(StageTimeline, { stages: [
    { name: "Profile live", state: "done", date: "2 Dec" }, { name: "Actively being presented", state: "current", date: "Now" }, { name: "In discussions", state: "future" },
  ] }));
  assert.match(html, /^<ol class="ds-stage-timeline" aria-label="Status timeline">/);
  assert.match(html, /data-state="done"><span class="ds-stage-timeline__dot" aria-hidden="true"><\/span><span class="ds-stage-timeline__name">Profile live<\/span><span class="ds-stage-timeline__date">2 Dec<\/span>/);
  assert.match(html, /data-state="current" aria-current="step">.*Actively being presented<\/span><span class="ds-stage-timeline__date">Now<\/span>/);
  assert.match(html, /data-state="future"><span class="ds-stage-timeline__dot" aria-hidden="true"><\/span><span class="ds-stage-timeline__name">In discussions<\/span><\/li>/);
  assert.equal(html.match(/aria-current/g)?.length, 1);
});

test("the header, market cards and their empty line", () => {
  assert.equal(renderToStaticMarkup(createElement(MarketHeader, { eyebrow: "Your market", title: "Actively being presented" })),
    '<header class="ds-market-header"><p class="ds-market-header__eyebrow">Your market</p><h1 class="ds-market-header__title ds-display">Actively being presented</h1></header>');
  const cards = renderToStaticMarkup(createElement(MarketCards, { title: "Markets we are working" }, [createElement(MarketCard, { key: "se", country: "Sweden", level: "Semi Pro" })]));
  assert.match(cards, /<h2 class="ds-market-cards__title">Markets we are working<\/h2><ul class="ds-market-cards__list"><li class="ds-market-card"><span class="ds-market-card__country">Sweden<\/span><span class="ds-market-card__level">Semi Pro<\/span><\/li><\/ul>/);
  const empty = renderToStaticMarkup(createElement(MarketCards, { title: "Markets we are working", empty: "Nothing yet." }, []));
  assert.match(empty, /<p class="ds-market-cards__empty">Nothing yet.<\/p>/);
  assert.doesNotMatch(empty, /<ul/);
});

test("a feedback card has the eyebrow, the topic, the words and one action; without an action, the done line", () => {
  const html = renderToStaticMarkup(createElement(FeedbackCard, { topic: "Video", action: createElement("a", { href: "/x", className: feedbackActionClass }, "Upload extra clips") }, "Clubs want more clips."));
  assert.match(html, /^<article class="ds-feedback-card" aria-label="Club feedback"><header class="ds-feedback-card__head"><p class="ds-feedback-card__eyebrow">Club feedback<\/p><p class="ds-feedback-card__topic">Video<\/p><\/header><p class="ds-feedback-card__body">Clubs want more clips.<\/p><div class="ds-feedback-card__action"><a href="\/x" class="ds-feedback-card__link">Upload extra clips<\/a><\/div><\/article>$/);
  const done = renderToStaticMarkup(createElement(FeedbackCard, { done: "Sent. The team is reviewing it." }, "Clubs want more clips."));
  assert.match(done, /<p class="ds-feedback-card__done">Sent. The team is reviewing it.<\/p><\/article>$/);
});
