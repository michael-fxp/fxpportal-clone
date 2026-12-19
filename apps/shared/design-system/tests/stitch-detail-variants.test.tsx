// Markup checks for the Player Detail Stitch mockup variants (portal 0.118.0, design system 0.20.0): DetailHeader card, Tabs folder, SectionCards joined,
// NextActionCard plain; issue #413: the progress chip beside the title (ProgressSteps inline is gone). Run with `pnpm test` in this package. The defaults keep their old markup.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DetailHeader, DetailHeaderDot, DetailHeaderMeta } from "../src/components/detail-header";
import { DetailHeaderAction } from "../src/components/detail-header-action";
import { FieldGrid } from "../src/components/field";
import { readFileSync } from "node:fs";
import { Tabs } from "../src/components/navigation";
import { NextActionCard } from "../src/components/next-action-card";
import { ProgressSteps } from "../src/components/progress-steps";
import { ProgressStepsPopover } from "../src/components/progress-steps-popover";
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

test("DetailHeader card (issue #413): titleAside sits right after the title, before the badges; the progress chip goes there; the band has no aside", () => {
  const chip = h(ProgressStepsPopover, { steps: [{ title: "Onboarding" }, { title: "Payment" }], current: 1 });
  const card = renderToStaticMarkup(h(DetailHeader, { title: "Ana", variant: "card", titleAside: chip, badges: h("span", null, "Active") }));
  assert.match(card, /<div class="ds-detail-header__title-row"><h1 [^>]*class="ds-detail-header__title">Ana<\/h1><div class="ds-detail-header__aside"><button type="button" class="ds-steps-chip" aria-label="Payment · 2\/2, onboarding progress step 2 of 2"[^>]*>.*?<\/button><\/div><div class="ds-detail-header__badges"><span>Active<\/span><\/div><\/div>/);
  assert.doesNotMatch(card, /ds-detail-header__footer/);
  assert.doesNotMatch(renderToStaticMarkup(h(DetailHeader, { title: "Ana", variant: "card" })), /__aside/);
  const css = readFileSync(new URL("../src/styles/detail.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-detail-header--card\{gap:0;padding:var\(--space-5\);/, "the card keeps its bottom padding without a footer");
  assert.match(css, /\.ds-detail-header__footer\{min-width:0;margin:var\(--space-5\) calc\(-1 \* var\(--space-5\)\) calc\(-1 \* var\(--space-5\)\);/, "a footer still runs to the card's foot");
});

test("Tabs folder, SectionCards joined and NextActionCard plain (no task icon) add their classes; ProgressSteps has no inline size any more (issue #413)", () => {
  assert.match(renderToStaticMarkup(h(Tabs, { tabs: [{ value: "a", label: "A" }], active: "a", variant: "folder" })), /^<div class="tabs tabs--folder" role="tablist"/);
  assert.match(renderToStaticMarkup(h(SectionCards, { variant: "joined", defaultValue: ["a"] }, h(SectionCard, { value: "a", title: "A" }, "body"))), /class="ds-section-cards ds-section-cards--joined"/);
  assert.doesNotMatch(renderToStaticMarkup(h(SectionCards, { defaultValue: [] }, h(SectionCard, { value: "a", title: "A" }))), /--joined/);
  const plain = renderToStaticMarkup(h(NextActionCard, { title: "Awaiting payment", variant: "plain" }));
  assert.match(plain, /^<section class="ds-next-action ds-next-action--plain"/);
  assert.doesNotMatch(plain, /ds-next-action__icon/);
  assert.match(renderToStaticMarkup(h(NextActionCard, { title: "Awaiting payment" })), /ds-next-action__icon/);
  // Issue #413: the Player Detail header's row of steps became ProgressStepsPopover; the default list keeps its markup and its descriptions.
  const list = renderToStaticMarkup(h(ProgressSteps, { steps: [{ title: "Onboarding", description: "Registered" }, { title: "Payment" }], current: 1 }));
  assert.match(list, /^<ol class="progress-steps" role="list"/);
  assert.match(list, /Registered/);
  assert.doesNotMatch(list, /progress-steps--inline/);
});

test("issue #414: DetailHeaderAction is an icon-only, borderless button named by aria-label inside a tooltip (a disabled one too); DetailHeaderDot is a hidden toned dot", () => {
  const edit = renderToStaticMarkup(h(DetailHeaderAction, { label: "Edit", icon: "edit" }));
  assert.match(edit, /^<span class="ds-tooltip-wrap"><button class="btn btn-clear btn-sm ds-detail-header__icon-action" type="button" aria-label="Edit"><svg [^>]*aria-hidden="true"[^>]*>.*?<\/svg><\/button><\/span>$/);
  assert.doesNotMatch(edit, />Edit</, "no visible words");
  const off = renderToStaticMarkup(h(DetailHeaderAction, { label: "Message", icon: "paper-plane", tooltip: "The player has no portal account yet", disabled: true }));
  assert.match(off, /<button class="btn btn-clear btn-sm ds-detail-header__icon-action" disabled="" type="button" aria-label="Message">/);
  const meta = renderToStaticMarkup(h(DetailHeaderMeta, null, "Portal registration · ", h(DetailHeaderDot, { tone: "warning" }), "Not in GHL"));
  assert.equal(meta, '<span class="ds-detail-header__part">Portal registration · <span class="ds-detail-header__dot ds-detail-header__dot--warning" aria-hidden="true"></span>Not in GHL</span>');
  const css = readFileSync(new URL("../src/styles/detail.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-detail-header \.btn\.ds-detail-header__icon-action\{width:36px;min-height:36px;padding:0;/, "a 36px square");
  assert.match(css, /\.ds-detail-header__dot--warning\{background:var\(--gold-text\)\}/, "the warning dot is a token");
});

test("FieldGrid: two columns by default, three on request; the pill-tab rule leaves the folder tabs alone", () => {
  assert.equal(renderToStaticMarkup(h(FieldGrid, null, h("div", null, "a"))), '<div class="ds-field-grid"><div>a</div></div>');
  assert.match(renderToStaticMarkup(h(FieldGrid, { columns: 3 }, "a")), /^<div class="ds-field-grid ds-field-grid--3">/);
  const css = readFileSync(new URL("../src/styles/tone-chip.css", import.meta.url), "utf8");
  assert.match(css, /\.tabs:not\(\.tabs--underline\):not\(\.tabs--folder\)\{[^}]*border-radius:999px/);
  assert.doesNotMatch(css, /^\.tabs:not\(\.tabs--underline\)\{/m);
});
