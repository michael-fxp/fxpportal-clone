// Markup checks for the Player Detail Stitch mockup variants (portal 0.118.0, design system 0.20.0): DetailHeader card, Tabs folder, SectionCards joined,
// NextActionCard plain and ProgressSteps inline. Run with `pnpm test` in this package. The defaults keep their old markup.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DetailHeader } from "../src/components/detail-header";
import { FieldGrid } from "../src/components/field";
import { readFileSync } from "node:fs";
import { Tabs } from "../src/components/navigation";
import { NextActionCard } from "../src/components/next-action-card";
import { ProgressSteps } from "../src/components/progress-steps";
import { SectionCard, SectionCards } from "../src/components/section-card";

test("DetailHeader card: the badges beside the title in one row and the footer under the body; the band keeps the badges under the meta", () => {
  const card = renderToStaticMarkup(h(DetailHeader, { title: "Ana", variant: "card", meta: ["1-Window Pathway"], badges: h("span", null, "Active"), footer: h("p", null, "steps") }));
  assert.match(card, /^<header class="ds-detail-header ds-detail-header--card"/);
  assert.match(card, /<div class="ds-detail-header__title-row"><h1 [^>]*class="ds-detail-header__title">Ana<\/h1><div class="ds-detail-header__badges"><span>Active<\/span><\/div><\/div><p class="ds-detail-header__meta">/);
  assert.match(card, /<div class="ds-detail-header__footer"><p>steps<\/p><\/div><\/header>$/);
  const band = renderToStaticMarkup(h(DetailHeader, { title: "Ana", meta: ["1-Window Pathway"], badges: h("span", null, "Active") }));
  assert.doesNotMatch(band, /title-row|__footer|--card/);
  assert.match(band, /<\/p><div class="ds-detail-header__badges">/);
});

test("Tabs folder, SectionCards joined, NextActionCard plain (no task icon) and ProgressSteps inline (no descriptions) add their classes", () => {
  assert.match(renderToStaticMarkup(h(Tabs, { tabs: [{ value: "a", label: "A" }], active: "a", variant: "folder" })), /^<div class="tabs tabs--folder" role="tablist"/);
  assert.match(renderToStaticMarkup(h(SectionCards, { variant: "joined", defaultValue: ["a"] }, h(SectionCard, { value: "a", title: "A" }, "body"))), /class="ds-section-cards ds-section-cards--joined"/);
  assert.doesNotMatch(renderToStaticMarkup(h(SectionCards, { defaultValue: [] }, h(SectionCard, { value: "a", title: "A" }))), /--joined/);
  const plain = renderToStaticMarkup(h(NextActionCard, { title: "Awaiting payment", variant: "plain" }));
  assert.match(plain, /^<section class="ds-next-action ds-next-action--plain"/);
  assert.doesNotMatch(plain, /ds-next-action__icon/);
  assert.match(renderToStaticMarkup(h(NextActionCard, { title: "Awaiting payment" })), /ds-next-action__icon/);
  const inline = renderToStaticMarkup(h(ProgressSteps, { steps: [{ title: "Onboarding", description: "Registered" }, { title: "Payment" }], current: 1, size: "inline" }));
  assert.match(inline, /^<ol class="progress-steps progress-steps--inline"/);
  assert.doesNotMatch(inline, /Registered/);
});

test("FieldGrid: two columns by default, three on request; the pill-tab rule leaves the folder tabs alone", () => {
  assert.equal(renderToStaticMarkup(h(FieldGrid, null, h("div", null, "a"))), '<div class="ds-field-grid"><div>a</div></div>');
  assert.match(renderToStaticMarkup(h(FieldGrid, { columns: 3 }, "a")), /^<div class="ds-field-grid ds-field-grid--3">/);
  const css = readFileSync(new URL("../src/styles/tone-chip.css", import.meta.url), "utf8");
  assert.match(css, /\.tabs:not\(\.tabs--underline\):not\(\.tabs--folder\)\{[^}]*border-radius:999px/);
  assert.doesNotMatch(css, /^\.tabs:not\(\.tabs--underline\)\{/m);
});
