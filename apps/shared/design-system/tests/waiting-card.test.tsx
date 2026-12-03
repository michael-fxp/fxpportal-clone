// Issue #362: the cards of "What is waiting for you" on the unpaid Home.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WaitingCard, WaitingCards } from "../src/components";

const noop = () => undefined;

test("a locked card: the head is one button with the lock and the line read out; the body is part of the card", () => {
  const html = renderToStaticMarkup(h(WaitingCard, { icon: "file-doc", title: "CV & Highlights Reel", line: "Goes live to clubs once your CV and video are approved", locked: true, onOpen: noop }, h("p", null, "Draft")));
  assert.match(html, /^<section class="ds-waiting-card is-locked" aria-label="CV &amp; Highlights Reel"><button type="button" class="ds-waiting-card__head" aria-label="CV &amp; Highlights Reel, locked. Goes live to clubs once your CV and video are approved">/);
  assert.match(html, /ds-waiting-card__lock/);
  assert.match(html, /<div class="ds-waiting-card__body"><p>Draft<\/p><\/div><\/section>$/);
});

test("an open card: no lock; a head without onOpen is not a button; no body without children", () => {
  const open = renderToStaticMarkup(h(WaitingCard, { icon: "users", title: "Players like you", line: "2 FXP players on your route" }));
  assert.ok(!open.includes("<button") && !open.includes("ds-waiting-card__lock") && !open.includes("ds-waiting-card__body"));
  assert.match(open, /<div class="ds-waiting-card__head">/);
  const tappable = renderToStaticMarkup(h(WaitingCard, { icon: "opportunities", title: "Opportunities", line: "23 opportunities", onOpen: noop }));
  assert.match(tappable, /aria-label="Opportunities. 23 opportunities"/);
  assert.match(tappable, /ds-waiting-card__go/);
});

test("the list drops missing cards and labels itself; its CSS is its own file, imported before tone-chip and player-theme", () => {
  const html = renderToStaticMarkup(h(WaitingCards, { label: "What is waiting for you" }, [h("span", { key: "a" }, "A"), null, false, h("span", { key: "b" }, "B")]));
  assert.equal([...html.matchAll(/<li>/g)].length, 2);
  assert.match(html, /<ul class="ds-waiting-cards" aria-label="What is waiting for you">/);
  const index = readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8");
  const at = (name: string) => index.indexOf(`@import "./${name}.css";`);
  for (const name of ["waiting-card", "countdown-units"]) assert.ok(at(name) > 0 && at(name) < at("tone-chip") && at(name) < at("player-theme"), name);
});
