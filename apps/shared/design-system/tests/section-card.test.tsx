// Markup checks for SectionCards, SectionCard and NextActionCard (issue #394). Run with `pnpm test` in this package. Toggling with the keyboard in a browser is the portal's Playwright test.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextActionCard } from "../src/components/next-action-card";
import { SectionCard, SectionCards } from "../src/components/section-card";

Object.assign(globalThis, { React });

const render = (props: { value?: string[]; defaultValue?: string[] }) => renderToStaticMarkup(h(SectionCards, { ...props, children: [
  h(SectionCard, { key: "a", value: "a", title: "Profile & Status", summary: "Stage 1 of 5: Profile live", description: "The player's status stage." }, "Stage body"),
  h(SectionCard, { key: "b", value: "b", title: "Recent Activity", summary: "5 entries" }, "Activity body"),
] }));

test("an open card: an h2 holding the header button with aria-expanded true, the summary and the caret; the description describes the button; the body is a region labelled by the button", () => {
  const html = render({ value: ["a"] });
  assert.match(html, /^<div[^>]*class="ds-section-cards"/);
  const button = html.match(/<h2[^>]*class="ds-section-card__heading"[^>]*><button[^>]*>/)?.[0] ?? "";
  assert.match(button, /aria-expanded="true"/); assert.match(button, /class="ds-section-card__trigger"/);
  const describedBy = button.match(/aria-describedby="([^"]+)"/)?.[1], triggerId = button.match(/ id="([^"]+)"/)?.[1];
  assert.ok(describedBy && triggerId, button);
  assert.ok(html.includes(`<p id="${describedBy}" class="ds-section-card__description">The player&#x27;s status stage.</p>`), "the description has the id the button points at");
  assert.match(html, /<span class="ds-section-card__title">Profile &amp; Status<\/span><span class="ds-section-card__summary">Stage 1 of 5: Profile live<\/span><svg[^>]*class="ds-section-card__caret"/);
  assert.match(html, new RegExp(`role="region"[^>]*aria-labelledby="${triggerId}"|aria-labelledby="${triggerId}"[^>]*role="region"`), "a labelled region");
  assert.ok(html.includes("Stage body"));
});

test("a closed card keeps its title, summary and description but renders no body; only the listed cards are open; no description, no aria-describedby", () => {
  const html = render({ value: ["a"] });
  assert.equal(html.match(/aria-expanded="false"/g)?.length, 1);
  assert.ok(html.includes("Recent Activity") && html.includes(">5 entries<"));
  assert.ok(!html.includes("Activity body"), "a closed body renders nothing that can take focus");
  const closed = html.match(/<button[^>]*aria-expanded="false"[^>]*>/)?.[0] ?? "";
  assert.doesNotMatch(closed, /aria-describedby/);
  const both = render({ defaultValue: ["a", "b"] });
  assert.equal(both.match(/aria-expanded="true"/g)?.length, 2, "several cards can be open at once");
  assert.equal(render({ value: [] }).match(/aria-expanded="true"/g), null);
});

test("headingLevel sets the heading; an empty summary is left out", () => {
  const html = renderToStaticMarkup(h(SectionCards, { value: ["x"] }, h(SectionCard, { value: "x", title: "Assets", summary: "", headingLevel: 3 }, "Body")));
  assert.match(html, /<h3[^>]*class="ds-section-card__heading"/);
  assert.doesNotMatch(html, /ds-section-card__summary/);
});

test("NextActionCard: the heading, the task with its clock, the action and the locked note; done shows a check and the grey card", () => {
  const html = renderToStaticMarkup(h(NextActionCard, { title: "Awaiting payment", description: "Payment link is sent from Approvals.", action: h("a", { href: "/approvals/s1" }, "Open in Approvals"), locked: "Locked until payment & onboarding complete." }));
  assert.match(html, /^<section class="ds-next-action" aria-label="Next Action"><h2 class="ds-next-action__heading">Next Action<\/h2>/);
  assert.match(html, /<p class="ds-next-action__title">Awaiting payment<\/p><p class="ds-next-action__description">Payment link is sent from Approvals\.<\/p>/);
  assert.match(html, /<div class="ds-next-action__action"><a href="\/approvals\/s1">Open in Approvals<\/a><\/div><p class="ds-next-action__locked"><svg[^>]*>.*?<\/svg>Locked until payment &amp; onboarding complete\.<\/p>/);
  const done = renderToStaticMarkup(h(NextActionCard, { done: true, title: "No pending action" }));
  assert.match(done, /class="ds-next-action is-done"/);
  assert.doesNotMatch(done, /ds-next-action__(action|locked|description)/);
});

test("the styles: a visible focus ring on the header, the caret turns when open, theme tokens only, imported by the package", () => {
  const css = readFileSync(new URL("../src/styles/section-card.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-section-card__trigger:focus-visible\{outline:2px solid var\(--focus\)/);
  assert.match(css, /\.ds-section-card__trigger\[data-state=open\] \.ds-section-card__caret\{transform:rotate\(180deg\)\}/);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /#[0-9a-fA-F]{3,8}\b/, "colours come from the theme tokens, so both themes follow");
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/section-card\.css";/);
  for (const story of ["SectionCards with NextActionCard", "NextActionCard"]) assert.ok(readFileSync(new URL("../src/stories/detail.stories.tsx", import.meta.url), "utf8").includes(`name: "${story}"`), story);
});
