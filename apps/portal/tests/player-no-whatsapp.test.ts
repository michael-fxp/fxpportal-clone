import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NEXT_TWO_DAYS } from "../src/lib/payment-flow-mail";
import { NEXT_CV_AND_VIDEO, PaymentScreenView } from "../src/components/payment-screen";
import type { PaymentScreen } from "../src/server/payment-flow";
import { TroublePanel } from "../src/components/payment-help";
import { supportTarget } from "../src/lib/support-target";
import type { SupportTarget } from "../src/lib/support-target";

// tsx compiles the components with the classic JSX runtime, which looks up a global React (see payment-flow-wording.test.ts).
Object.assign(globalThis, { React });

/*
 * Issue #364 (R2 §6.1, §6.2): no player screen mentions WhatsApp; after payment everything happens in portal Messages, before it the onboarding email.
 * The search covers the player-facing screens and their libs. It leaves out staff, closer and admin forms, the club-facing card's contact (lib/club-card.ts, unchanged) and the
 * GHL message code (the automatic WhatsApp messages stay, owner decision).
 */
const PLAYER_FILES = [
  "src/components/player-portal-shell.tsx", "src/server/own-contacts.ts", "src/lib/player-contacts.ts",
  "src/components/payment-screen.tsx", "src/components/payment-help.tsx", "src/components/payment-wizard.tsx", "src/components/player-payment-step.tsx",
  "src/components/youre-in.tsx", "src/components/unpaid-home.tsx", "src/components/player-club-card.tsx",
  "../shared/design-system/src/components/player-contacts-card.tsx",
];

test("issue #364: the player-facing components and libs never say whatsapp or wa.me", () => {
  for (const file of PLAYER_FILES) {
    assert.doesNotMatch(readFileSync(resolve(file), "utf8"), /whatsapp|wa\.me/i, file);
  }
});

test("issue #364: the You're in screen says we message you here in the portal", () => {
  assert.equal(NEXT_TWO_DAYS[2], "If we need anything from you, we message you here in the portal.");
  assert.ok(!NEXT_TWO_DAYS.some(line => /whatsapp/i.test(line)));
});

const screen = (patch: Partial<PaymentScreen> = {}) => ({
  status: "funds_received", statusLabel: "Funds received", playerText: "You're in", expiresOn: "2026-11-30", expiresText: "November 30, 2026", expired: false, reopen: null, expiredOn: "",
  packageLabel: "One Window", windows: "Winter 2027", price: "€2,500.00", standardPrice: "€2,500.00", saving: "€0.00", priceLine: "", split: null,
  banks: [{ currency: "EUR", primary: true, amounts: ["€2,500.00"], details: { accountName: "FXP", bankName: "Bank", accountNumber: "DE00", routing: "", address: "" } }],
  reference: "FXP-7K2Q9M", canUpload: false, amountStillDue: null, sent: { amount: "€2,500.00", onText: "November 18, 2026" }, rejection: null,
  card: { split: false, invoiceUrl: null, declined: null, returned: false, price: "€2,625.00", reasonLabel: "", requestedText: null }, termsPath: "/terms",
  second: null, clubOutreachStartedAt: "2026-11-20T09:00:00.000Z", ...patch,
}) as unknown as PaymentScreen;
const visible = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

test("issue #364: once fully paid, the payment screen's box reads the CV and video copy, not Club outreach started", () => {
  const text = visible(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen(), playerName: "Ana Striker", embedded: true })));
  assert.equal(NEXT_CV_AND_VIDEO, "Next: your CV and highlight video. Once both are approved, we start presenting you to clubs.");
  assert.ok(text.includes(NEXT_CV_AND_VIDEO), "the new copy");
  assert.ok(!/Club outreach started|started presenting you to clubs/.test(text), "the old title and line are gone");
  assert.ok(text.includes("If we need anything from you, we message you here in the portal."), "You're in shows the portal line");
  assert.doesNotMatch(text, /whatsapp/i);
  // Shown at the same time as before: only once the outreach has started.
  assert.ok(!visible(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ clubOutreachStartedAt: null }), embedded: true }))).includes(NEXT_CV_AND_VIDEO));
});

test("issue #364: Having trouble paying? offers the onboarding email (the player has not paid), not WhatsApp; issue #438: \"Message the team\" with the setting on, no mailto left", () => {
  const panel = (support?: SupportTarget) => renderToStaticMarkup(createElement(TroublePanel, { onOtherCurrency: () => undefined, canSwitch: false, defaultOpen: true, ...(support ? { support } : {}) }));
  const email = panel();
  assert.match(email, /<a class="btn btn-secondary btn-sm" href="mailto:onboarding@futxperform\.com">.*Email onboarding@futxperform\.com<\/a>/);
  assert.match(email, /Still stuck\? We(&#x27;|')ll help you by email\./);
  assert.doesNotMatch(email, /wa\.me|whatsapp/i);
  const thread = panel(supportTarget("player", "gated", true, "payment-trouble"));
  assert.match(thread, /<a class="btn btn-secondary btn-sm" href="\/player\/messages\/team\?from=payment-trouble">.*Message the team<\/a>/);
  assert.match(thread, /Still stuck\? Message the team and we(&#x27;|')ll help\./);
  assert.doesNotMatch(thread, /mailto:|onboarding@futxperform\.com/);
});
