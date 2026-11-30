// Markup checks for the Membership page pieces (portal issue #233): the member card, its facts and the document links. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocumentLink, DocumentList, MemberCard, MemberFacts } from "../src/components/member-card";

test("the member card shows the name as the page heading, the member number and the since line", () => {
  const html = renderToStaticMarkup(createElement(MemberCard, { name: "Pay Funds", number: "FXP-QAFUND", since: "Member since 22/11/2026" }));
  // Issue #300: the eyebrow, name and id sit in the card's face (the metal card in the player frame); the name takes the display type.
  assert.match(html, /^<section class="ds-member-card" aria-label="Member: Pay Funds"><div class="ds-member-card__face"><p class="ds-member-card__eyebrow">Member<\/p><h1 class="ds-member-card__name ds-display">Pay Funds<\/h1>/);
  assert.match(html, /<dt>Member number<\/dt><dd class="fxp-figure">FXP-QAFUND<\/dd>/);
  assert.match(html, /<dd>Member since 22\/11\/2026<\/dd>/);
});

test("facts are label and value rows with an optional detail line", () => {
  const html = renderToStaticMarkup(createElement(MemberFacts, { label: "Your program", facts: [{ label: "Program", value: "One Window" }, { label: "Investment", value: "Part 1 of 2 paid", detail: "Next: €1,250.00" }] }));
  assert.match(html, /^<dl class="ds-member-facts" aria-label="Your program">/);
  assert.match(html, /<dt>Program<\/dt><dd>One Window<\/dd>/);
  assert.match(html, /<dd>Part 1 of 2 paid<span class="ds-member-facts__detail">Next: €1,250.00<\/span><\/dd>/);
  // Issue #300: a positive fact (Paid in full) carries a check-circle, so the green is never the only signal.
  const paid = renderToStaticMarkup(createElement(MemberFacts, { label: "Your program", facts: [{ label: "Investment", value: "Paid in full", tone: "positive" }] }));
  assert.match(paid, /<dd data-tone="positive"><span class="ds-member-facts__positive"><svg [^>]*aria-hidden="true"[\s\S]*<\/svg>Paid in full<\/span><\/dd>/);
});

test("a document link opens its href (a new tab when asked); the list shows its note", () => {
  const link = renderToStaticMarkup(createElement(DocumentLink, { href: "/api/player/invoices/p1", title: "Invoice INV-1", line: "22/11/2026", newTab: true }));
  assert.match(link, /^<li class="ds-document-link"><a href="\/api\/player\/invoices\/p1" target="_blank" rel="noopener">/);
  assert.match(link, /<span class="ds-document-link__title">Invoice INV-1<\/span><span class="ds-document-link__line">22\/11\/2026<\/span>/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(DocumentLink, { href: "/player/agreement", title: "Player Agreement" })), /target=/);
  const list = renderToStaticMarkup(createElement(DocumentList, { label: "Documents", note: "Your invoice shows here once it is issued." }));
  assert.equal(list, '<div class="ds-document-list"><ul aria-label="Documents"></ul><p class="ds-document-list__note">Your invoice shows here once it is issued.</p></div>');
});
