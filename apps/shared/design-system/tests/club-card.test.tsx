// Issues #232, #309, #384: the reusable club card ("How clubs see you"), its highlight block and the share button.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ClubCard, ClubCardFace, ClubHighlight, ShareLinkButton } from "../src/components";

const indexCss = readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8");

test("renders the trading card: the position tag, the name, the meta line of the facts with a value, the tiles (Target highlighted) and the actions; no shield", () => {
  const html = renderToStaticMarkup(h(ClubCard, {
    heading: "How clubs see you", name: "Ana Striker", position: { code: "ST", name: "Striker" }, avatar: "/photo.jpg", nameAs: "h1",
    facts: [{ label: "Height", value: "183 cm" }, { label: "Preferred foot", value: "" }],
    tiles: [{ label: "Now", icon: "t-shirt", title: "Santos B", detail: "Semi pro" }, { label: "Target", title: "", highlight: true }],
    highlight: h(ClubHighlight, { emptyText: "Not ready" }), actions: h("a", { href: "/x" }, "Contact via FXP"),
  }));
  assert.match(html, /^<link rel="preload" as="image" href="\/photo.jpg"\/><section class="ds-club-card ds-club-card--trading" aria-label="How clubs see you"><p class="ds-club-card__eyebrow">How clubs see you<\/p><div class="ds-trading-card">/);
  assert.match(html, /<span class="ds-trading-card__position" role="img" aria-label="Position: Striker" title="Striker">ST<\/span>/);
  assert.match(html, /<span class="ds-trading-card__art" aria-hidden="true"><img src="\/photo.jpg" alt=""\/><\/span>/);
  assert.match(html, /<h1 class="ds-trading-card__name ds-display">Ana Striker<\/h1>/);
  assert.match(html, /<dl class="ds-trading-card__meta"><div><dt class="sr-only">Height<\/dt><dd>183 cm<\/dd><\/div><\/dl>/, "only the facts with a value, each with its label for screen readers");
  assert.doesNotMatch(html, /Preferred foot/);
  assert.match(html, /<ul class="ds-club-card__tiles"><li class="ds-club-tile">/);
  assert.match(html, /<span class="ds-club-tile__title">Santos B<\/span><span class="ds-club-tile__detail">Semi pro<\/span>/);
  assert.match(html, /<li class="ds-club-tile" data-highlight="">.*Target<\/span><span class="ds-club-tile__title"><span class="ds-club-card__empty">Not recorded<\/span><\/span><\/li>/);
  assert.equal(html.match(/data-highlight/g)?.length, 1, "Target is the only highlighted tile");
  assert.match(html, /<p class="ds-club-highlight__empty">Not ready<\/p>/);
  assert.match(html, /<div class="ds-club-card__actions"><a href="\/x">Contact via FXP<\/a><\/div><\/section>$/);
  assert.doesNotMatch(html, /shield|ds-club-card__(?:hero|facts)/);
  assert.match(indexCss, /@import "\.\/club-card\.css";/);
  assert.doesNotMatch(indexCss, /shield/);
});

test("without a photo the card shows the gold silhouette", () => {
  const html = renderToStaticMarkup(h(ClubCard, { name: "Ana", facts: [] }));
  assert.match(html, /<section class="ds-club-card ds-club-card--trading" aria-label="Ana player card"><div class="ds-trading-card"><span class="ds-trading-card__art" aria-hidden="true"><svg/);
});

test("headerAside sits on the eyebrow's line (Membership on Me)", () => {
  const html = renderToStaticMarkup(h(ClubCard, { heading: "How clubs see you", headerAside: h("a", { href: "/player/membership" }, "Membership"), name: "Ana", facts: [] }));
  assert.match(html, /<div class="ds-club-card__head"><p class="ds-club-card__eyebrow">How clubs see you<\/p><span class="ds-club-card__aside"><a href="\/player\/membership">Membership<\/a><\/span><\/div><div class="ds-trading-card">/);
});

test("face: the card's face only (tag, portrait, name, meta line); no tiles, highlight or actions", () => {
  const html = renderToStaticMarkup(h(ClubCard, {
    face: true, heading: "How clubs see you", name: "Ana Striker", position: "ST", nameAs: "h1", facts: [{ label: "Age", value: "21" }, { label: "Nationality", value: "Brazil" }],
    tiles: [{ label: "Target", title: "Pro", highlight: true }], highlight: h(ClubHighlight, { emptyText: "Not ready" }), actions: h("a", { href: "/x" }, "Contact via FXP"),
  }));
  assert.match(html, /^<section class="ds-club-card ds-club-card--trading ds-club-card--face" aria-label="How clubs see you"><p class="ds-club-card__eyebrow">How clubs see you<\/p><div class="ds-trading-card">/);
  assert.match(html, /<span class="ds-trading-card__position" role="img" aria-label="Position: ST" title="ST">ST<\/span>/);
  assert.match(html, /<h1 class="ds-trading-card__name ds-display">Ana Striker<\/h1><dl class="ds-trading-card__meta"><div><dt class="sr-only">Age<\/dt><dd>21<\/dd><\/div><div><dt class="sr-only">Nationality<\/dt><dd>Brazil<\/dd><\/div><\/dl><\/div><\/div><\/section>$/);
  assert.doesNotMatch(html, /ds-club-card__tiles|ds-club-tile|data-highlight|ds-club-highlight|ds-club-card__actions|Contact via FXP/);
});

test("ClubCardFace alone (the player shell's hero): the face with the name as a strong, no section or eyebrow", () => {
  const html = renderToStaticMarkup(h(ClubCardFace, { className: "x", nameAs: "strong", name: "Ana", position: "CB", facts: [{ label: "Nationality", value: "Spain" }] }));
  assert.match(html, /^<div class="ds-trading-card x"><span class="ds-trading-card__position" role="img" aria-label="Position: CB" title="CB">CB<\/span>/);
  assert.match(html, /<strong class="ds-trading-card__name ds-display">Ana<\/strong><dl class="ds-trading-card__meta"><div><dt class="sr-only">Nationality<\/dt><dd>Spain<\/dd><\/div><\/dl><\/div><\/div>$/);
});

test("one action (the public card's Contact via FXP) takes the full width", () => {
  assert.match(readFileSync(new URL("../src/styles/club-card.css", import.meta.url), "utf8"), /\.ds-club-card--trading \.ds-club-card__actions>:only-child\{grid-column:1\/-1\}/);
});

test("the highlight plays a portal video in place and opens an outside link in a new tab", () => {
  assert.match(renderToStaticMarkup(h(ClubHighlight, { src: "/card/a/video", emptyText: "x" })), /<video class="ds-club-highlight__video" src="\/card\/a\/video" controls="" preload="metadata" playsInline=""><\/video>/);
  assert.match(renderToStaticMarkup(h(ClubHighlight, { href: "https://youtu.be/a", emptyText: "x" })), /<a class="ds-club-highlight__link" href="https:\/\/youtu.be\/a" target="_blank" rel="noopener noreferrer">Watch highlights/);
});

test("the share button starts with an empty live note for \"Link copied\"", () => {
  const html = renderToStaticMarkup(h(ShareLinkButton, { url: "/card/a" }));
  assert.match(html, /Share card<\/button><p class="ds-share-link__note" aria-live="polite"><\/p>/);
});
