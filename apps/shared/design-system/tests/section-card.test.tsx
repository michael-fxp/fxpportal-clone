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

test("issue #414: NextActionCard banner: the same parts in the same order with the banner class and no task icon; the CSS puts the action right from 768px and keeps it at its own width", () => {
  const html = renderToStaticMarkup(h(NextActionCard, { variant: "banner", title: "Awaiting payment", description: "Send the payment link from Approvals.", action: h("a", { href: "/approvals/s1" }, "Open in Approvals"), locked: "Locked until payment & onboarding complete." }));
  assert.match(html, /^<section class="ds-next-action ds-next-action--banner" aria-label="Next Action"><h2 class="ds-next-action__heading">Next Action<\/h2><div class="ds-next-action__task"><div class="ds-next-action__text"><p class="ds-next-action__title">Awaiting payment<\/p><p class="ds-next-action__description">Send the payment link from Approvals\.<\/p><\/div><\/div><div class="ds-next-action__action"><a href="\/approvals\/s1">Open in Approvals<\/a><\/div><p class="ds-next-action__locked">/);
  assert.doesNotMatch(html, /ds-next-action__icon/, "no clock: the banner leads with its label");
  assert.match(renderToStaticMarkup(h(NextActionCard, { variant: "banner", done: true, title: "No pending action" })), /class="ds-next-action ds-next-action--banner is-done"/);
  const css = readFileSync(new URL("../src/styles/section-card.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-next-action--banner\{grid-template-columns:minmax\(0,1fr\);grid-template-areas:"heading" "task" "action" "locked";/, "one column on a phone, the action under the text");
  assert.match(css, /@media\(min-width:768px\)\{\s*\.ds-next-action--banner\{grid-template-columns:minmax\(0,1fr\) auto;grid-template-areas:"heading action" "task action" "locked locked";/, "the action on the right from 768px");
  assert.match(css, /\.ds-next-action--banner \.ds-next-action__action>:is\(a,button\)\{width:auto\}/);
  assert.doesNotMatch(css, /\.ds-next-action--banner[^{]*\{[^}]*#[0-9a-f]{3,6}/i, "tokens only");
});

test("the styles: a visible focus ring on the header, the caret turns when open, theme tokens only, imported by the package", () => {
  const css = readFileSync(new URL("../src/styles/section-card.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-section-card__header:has\(\.ds-section-card__trigger:focus-visible\)\{outline:2px solid var\(--focus\)/);
  assert.match(css, /@supports not selector\(:has\(\*\)\)\{\.ds-section-card__trigger:focus-visible\{outline:2px solid var\(--focus\)/, "without :has() the ring stays on the button");
  assert.match(css, /\.ds-section-card__trigger\[data-state=open\] \.ds-section-card__caret\{transform:translateY\(-50%\) rotate\(180deg\)\}/);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /#[0-9a-fA-F]{3,8}\b/, "colours come from the theme tokens, so both themes follow");
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/section-card\.css";/);
  for (const story of ["SectionCards with NextActionCard", "NextActionCard"]) assert.ok(readFileSync(new URL("../src/stories/detail.stories.tsx", import.meta.url), "utf8").includes(`name: "${story}"`), story);
});

test("issue #412: the heading and the description sit in one header, so hover and focus highlight all of it and a click on the description toggles", () => {
  const html = render({ value: ["a"] });
  const header = html.match(/<div class="ds-section-card__header"><h2[^>]*class="ds-section-card__heading"[^>]*><button[^>]*aria-describedby="([^"]+)"[^>]*>[\s\S]*?<\/button><\/h2><p id="([^"]+)" class="ds-section-card__description">The player&#x27;s status stage\.<\/p><\/div>/);
  assert.ok(header, "the header wraps the h2 and the description");
  assert.equal(header[1], header[2], "the description still describes the button");
  assert.match(html, /<div class="ds-section-card__header"><h2[^>]*class="ds-section-card__heading"[^>]*><button[^>]*>.*?Recent Activity.*?<\/button><\/h2><\/div>/, "a card with no description still has the header");
  const three = renderToStaticMarkup(h(SectionCards, { variant: "joined", value: [] }, h(SectionCard, { value: "x", title: "Assets", description: "Files.", headingLevel: 3 })));
  assert.match(three, /class="ds-section-cards ds-section-cards--joined"[\s\S]*<div class="ds-section-card__header"><h3[^>]*class="ds-section-card__heading"/, "joined variant and heading level kept");

  const css = readFileSync(new URL("../src/styles/section-card.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.ds-section-card__header\{position:relative;/, "the header holds the stretched hit area and the caret");
  assert.match(css, /\.ds-section-card__header:hover\{background:var\(--surface-subtle\)\}/, "hover highlights the whole header");
  assert.match(css, /\.ds-section-card__header:has\(\.ds-section-card__trigger:focus-visible\)\{outline:2px solid var\(--focus\)/, "keyboard focus rings the whole header");
  assert.match(css, /@supports selector\(:has\(\*\)\)\{\.ds-section-card__trigger:focus-visible\{outline:none\}\}/, "one ring, not two");
  assert.match(css, /\.ds-section-card__trigger::after\{content:"";position:absolute;inset:0\}/, "the button's hit area covers the description");
  assert.match(css, /\.ds-section-card__caret\{position:absolute;top:50%;[^}]*transform:translateY\(-50%\)/, "the caret is centred on the header");
  for (const rule of css.match(/\.ds-section-card__description\{[^}]*padding:[^}]*\}/g) ?? []) assert.match(rule, /padding:0 calc\(var\(--space-[45]\) \+ 18px \+ var\(--space-3\)\)/, `the description clears the centred caret: ${rule}`);
  assert.equal(css.match(/\.ds-section-card__description\{[^}]*padding:[^}]*\}/g)?.length, 4, "base, phone, joined and joined phone");
  assert.doesNotMatch(css, /\.ds-section-card__trigger:hover/, "no title-row-only hover left");
  assert.match(css, /\.ds-section-cards--joined>\.ds-section-card:first-child>\.ds-section-card__header\{border-radius:15px 15px 0 0\}/, "joined: the first row keeps its top radius");
  assert.match(css, /\.ds-section-cards--joined \.ds-section-card__header:hover\{background:color-mix\(in srgb,var\(--surface-subtle\) 50%,transparent\)\}/);
});

test("SectionCard badge slot renders inline beside the title and supports optional id", () => {
  const html = renderToStaticMarkup(h(SectionCards, { value: ["pack"] },
    h(SectionCard, { id: "section-pack", value: "pack", title: "Welcome Pack", badge: h("span", { className: "ds-tone-chip" }, "Not uploaded"), description: "PDF attachment." }, "Pack body"),
  ));
  assert.match(html, /id="section-pack"/);
  assert.match(html, /<span class="ds-section-card__title-group"><span class="ds-section-card__title">Welcome Pack<\/span><span class="ds-section-card__badge"><span class="ds-tone-chip">Not uploaded<\/span><\/span><\/span>/);
  assert.doesNotMatch(html, /ds-section-card__summary/);
  const noBadge = renderToStaticMarkup(h(SectionCards, { value: [] }, h(SectionCard, { value: "a", title: "Plain", badge: "" })));
  assert.doesNotMatch(noBadge, /ds-section-card__badge|ds-section-card__title-group/);
});
