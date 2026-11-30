// Issue #232: the reusable club card ("How clubs see you"), its highlight block and the share button.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ClubCard, ClubHighlight, ShareLinkButton } from "../src/components";

const indexCss = readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8");

test("renders the shield, the facts with the empty text for missing values, the tiles and the actions", () => {
  const html = renderToStaticMarkup(h(ClubCard, {
    heading: "How clubs see you", name: "Ana Striker", position: "ST", country: "Brazil", flag: "br", avatar: "/photo.jpg", nameAs: "h1",
    facts: [{ label: "Height", value: "183 cm" }, { label: "Preferred foot", value: "" }],
    tiles: [{ label: "Now", icon: "t-shirt", title: "Santos B", detail: "Semi pro" }, { label: "Target", title: "" }],
    highlight: h(ClubHighlight, { emptyText: "Not ready" }), actions: h("a", { href: "/x" }, "Contact via FXP"),
  }));
  assert.match(html, /<section class="ds-club-card" aria-label="How clubs see you"><p class="ds-club-card__eyebrow">How clubs see you<\/p>/);
  assert.match(html, /<h1 class="ds-shield-card__name"[^>]*>Ana Striker<\/h1>/);
  assert.match(html, /<dt>Height<\/dt><dd>183 cm<\/dd>/);
  assert.match(html, /<dt>Preferred foot<\/dt><dd><span class="ds-club-card__empty">Not recorded<\/span><\/dd>/);
  assert.match(html, /<span class="ds-club-tile__title">Santos B<\/span><span class="ds-club-tile__detail">Semi pro<\/span>/);
  assert.match(html, /Target<\/span><span class="ds-club-tile__title"><span class="ds-club-card__empty">Not recorded<\/span><\/span><\/li>/);
  assert.match(html, /<p class="ds-club-highlight__empty">Not ready<\/p>/);
  assert.match(html, /<div class="ds-club-card__actions"><a href="\/x">Contact via FXP<\/a><\/div>/);
  assert.match(indexCss, /@import "\.\/club-card\.css";/);
});

test("the highlight plays a portal video in place and opens an outside link in a new tab", () => {
  assert.match(renderToStaticMarkup(h(ClubHighlight, { src: "/card/a/video", emptyText: "x" })), /<video class="ds-club-highlight__video" src="\/card\/a\/video" controls="" preload="metadata" playsInline=""><\/video>/);
  assert.match(renderToStaticMarkup(h(ClubHighlight, { href: "https://youtu.be/a", emptyText: "x" })), /<a class="ds-club-highlight__link" href="https:\/\/youtu.be\/a" target="_blank" rel="noopener noreferrer">Watch highlights/);
});

test("the share button starts with an empty live note for \"Link copied\"", () => {
  const html = renderToStaticMarkup(h(ShareLinkButton, { url: "/card/a" }));
  assert.match(html, /Share card<\/button><p class="ds-share-link__note" aria-live="polite"><\/p>/);
});
