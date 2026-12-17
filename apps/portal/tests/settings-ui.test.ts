import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeProvider, themeRadioTarget } from "@fxp/design-system";
import { GuardianCard } from "../src/components/guardian-card";
import { PaymentSettingsCard, bankTabLabel, isBankConfigured, paymentSavePayload } from "../src/components/payment-settings-card";
import { PrivacySettingsCard } from "../src/components/privacy-settings-card";
import { SettingsPasswordForm } from "../src/components/settings-password-form";
import { SettingsView, defaultOpenSections, nextToggleAllSections, settingsSectionIds } from "../src/components/settings-view";
import { BANK_KEYS, EUR_SWIFT } from "../src/lib/payment-plan";
import type { BankDetails } from "../src/lib/payment-plan";
import type { WelcomePackVersion } from "../src/lib/welcome-pack";
import type { PaymentSettings } from "../src/server/payment-flow";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

const SEPA: BankDetails = {
  accountName: "Sandbox Business",
  bankName: "Example Bank Europe",
  accountNumber: "DE00000000000000000000",
  routing: "EXAMPDEFF",
  address: "Example Street 1, Berlin, Germany",
};

const SWIFT: BankDetails = {
  accountName: "Sandbox Business",
  bankName: "Example International Bank",
  accountNumber: "DE00111122223333444455",
  routing: "EXAMPDEFFXXX",
  address: "Example Street 2, Berlin, Germany",
  intermediaryBank: "Example Intermediary SA",
  intermediaryBic: "EXAMPFRPP",
};

const PAYMENT: PaymentSettings = {
  flow: true,
  banks: { EUR: SEPA, [EUR_SWIFT]: SWIFT },
  rates: {},
  welcomeVideoUrl: "https://player.vimeo.com/video/123",
  firstWeekVideoUrl: "https://player.vimeo.com/video/456",
  filmingGuideVideoUrl: "https://portal.example.test/guide.mp4",
  tolerance: { short_payment_tolerance_percent: 1, short_payment_tolerance_cap_minor: 1500 },
  autoConvert: false,
};

const PACK: WelcomePackVersion = {
  id: "pack-1",
  label: "1.2",
  fileName: "welcome-pack.pdf",
  sizeBytes: 512_000,
  uploadedAt: "2026-11-20T10:00:00Z",
  uploadedBy: "Ada Admin",
};

const renderSettings = (props: Parameters<typeof SettingsView>[0], theme: "light" | "dark" | "system" = "dark") =>
  renderToStaticMarkup(h(ThemeProvider, { initialPreference: theme }, h(SettingsView, props)));

test("SettingsView: default open state opens Payment settings only when visible; Expand/Collapse all toggles every section", () => {
  const adminFlags = { payment: true, packs: true, ghlSync: true };
  const adminIds = settingsSectionIds(adminFlags);
  assert.deepEqual(adminIds, ["password", "payment", "welcome-pack", "ghl-sync", "sessions"]);
  assert.deepEqual(defaultOpenSections(adminFlags), ["payment"]);
  assert.deepEqual(nextToggleAllSections(["payment"], adminIds), adminIds, "Expand all opens every visible section");
  assert.deepEqual(nextToggleAllSections(adminIds, adminIds), [], "Collapse all closes every section when all are open");
  assert.deepEqual(nextToggleAllSections([], adminIds), adminIds, "Expand all opens every section from fully collapsed");

  const playerFlags = { payment: false, packs: false, ghlSync: false };
  const playerIds = settingsSectionIds(playerFlags);
  assert.deepEqual(playerIds, ["password", "sessions"]);
  assert.deepEqual(defaultOpenSections(playerFlags), [], "without Payment settings, all sections start collapsed");
});

test("SettingsView (admin on staging): visible header, Preferences card, default open Payment settings, collapsed sections with header badges", () => {
  const html = renderSettings({
    sound: true,
    payment: PAYMENT,
    approver: true,
    packs: [],
    ghlSync: { on: false },
  });
  assert.match(html, /<h1>Settings<\/h1>/);
  assert.match(html, />Expand all<\/button>/);
  // Preferences card: Appearance radiogroup + Notification sounds switch in one card.
  assert.match(html, /class="form-card settings-preferences-card"/);
  assert.match(html, /id="heading-appearance"[^>]*>Appearance<\/h2>/);
  assert.match(html, /role="radiogroup"[^>]*aria-labelledby="heading-appearance"/);
  assert.match(html, /role="radio"[^>]*aria-checked="true"[^>]*tabindex="0"[^>]*data-theme-option="dark"[^>]*>Dark<\/button>/);
  assert.match(html, /id="heading-notifications"[^>]*>Notification sounds<\/h2>/);
  assert.match(html, /role="switch"[^>]*aria-checked="true"[^>]*aria-label="Play a sound"/);

  // Payment settings is open by default; the other four sections start collapsed.
  assert.equal(html.match(/aria-expanded="true"/g)?.length, 1);
  assert.equal(html.match(/aria-expanded="false"/g)?.length, 4);
  assert.ok(html.includes("Save payment settings"));
  assert.ok(html.includes("Save tolerance and conversion"));
  assert.ok(!html.includes('name="newPassword"'), "Change password starts collapsed");

  // Header badges on collapsed sections.
  assert.match(html, /Welcome Pack[\s\S]*?Not uploaded/);
  assert.match(html, /GHL sync[\s\S]*?OFF/);
  // Issue #539 (AC 7): the sign-in history (and its count) is read only when its section first opens, so the closed header has no count yet.
  assert.match(html, /Sign in Sessions/);
  assert.doesNotMatch(html, /\d+ attempts?</);

  // Expanded view flips button to Collapse all and renders all section bodies.
  const allOpen = renderSettings({
    sound: true,
    payment: PAYMENT,
    approver: true,
    packs: [PACK],
    ghlSync: { on: true, since: "2026-11-29T02:00:00.000Z", until: "2026-11-29T03:00:00.000Z", byId: "a", byName: "Ada" },
    initialOpen: settingsSectionIds({ payment: true, packs: true, ghlSync: true }),
  });
  assert.match(allOpen, />Collapse all<\/button>/);
  assert.equal(allOpen.match(/aria-expanded="true"/g)?.length, 5);
  assert.match(allOpen, /Welcome Pack[\s\S]*?>1\.2</);
  assert.match(allOpen, /GHL sync[\s\S]*?ON/);
  assert.ok(allOpen.includes('name="newPassword"'));
  assert.ok(allOpen.includes("Upload new version"));
  assert.ok(allOpen.includes("Allow sync to GHL"));
  assert.ok(allOpen.includes('aria-label="Sign-in time range"'));
});

test("SettingsView (role-conditional): non-approver reviewer has read-only tolerance; player gets Guardian and Privacy without staff sections", () => {
  const reviewerHtml = renderSettings({
    sound: false,
    payment: PAYMENT,
    approver: false,
    packs: null,
    ghlSync: null,
  });
  assert.ok(reviewerHtml.includes("Save payment settings"));
  assert.ok(!reviewerHtml.includes("Save tolerance and conversion"), "only funds approvers see the tolerance save button");
  assert.ok(!reviewerHtml.includes("Welcome Pack"));
  assert.ok(!reviewerHtml.includes("GHL sync"));

  const playerHtml = renderSettings({
    sound: null,
    payment: null,
    approver: false,
    packs: null,
    ghlSync: null,
    guardian: h(GuardianCard, { state: { access: "eligible", saved: null, prefill: null } }),
    privacy: h(PrivacySettingsCard, { requestedAt: null }),
  }, "system");
  assert.ok(!playerHtml.includes("Notification sounds"), "hidden when sound is null");
  assert.ok(playerHtml.includes("Guardian"));
  assert.ok(playerHtml.includes("Your data"));
  assert.ok(!playerHtml.includes("Payment settings"));
  assert.ok(!playerHtml.includes("Welcome Pack"));
  assert.ok(!playerHtml.includes("GHL sync"));
  assert.equal(playerHtml.match(/aria-expanded="true"[^>]*class="ds-section-card__trigger"|class="ds-section-card__trigger"[^>]*aria-expanded="true"/g), null, "all player collapsible sections start collapsed");
  assert.equal(playerHtml.match(/aria-expanded="false"[^>]*class="ds-section-card__trigger"|class="ds-section-card__trigger"[^>]*aria-expanded="false"/g)?.length, 2, "Change password and Sign in Sessions");
});

test("Theme radiogroup keyboard navigation wraps across Light, Dark and System", () => {
  assert.equal(themeRadioTarget(0, "ArrowRight", 3), 1);
  assert.equal(themeRadioTarget(1, "ArrowRight", 3), 2);
  assert.equal(themeRadioTarget(2, "ArrowRight", 3), 0);
  assert.equal(themeRadioTarget(0, "ArrowLeft", 3), 2);
  assert.equal(themeRadioTarget(2, "Home", 3), 0);
  assert.equal(themeRadioTarget(0, "End", 3), 2);
});

test("PaymentSettingsCard: currency tabs show configured dots, preserve edits across keys, and build one save payload with all BANK_KEYS including EUR:swift", () => {
  const html = renderToStaticMarkup(h(PaymentSettingsCard, { initial: PAYMENT, approver: true }));
  assert.match(html, /role="tablist"[^>]*aria-label="Bank account currency"/);
  for (const key of BANK_KEYS) {
    assert.ok(html.includes(`data-tab-value="${key}"`), `tab present for ${key}`);
    assert.ok(html.includes(`>${bankTabLabel(key)}<`), `label present for ${key}`);
  }
  // EUR and EUR:swift are configured (2 gold indicator dots); GBP is not.
  assert.equal(html.match(/class="ds-attached-tabs__dot"/g)?.length, 2);
  assert.match(html, /data-tab-value="EUR"[^>]*data-indicated="true"/);
  assert.match(html, /data-tab-value="EUR:swift"[^>]*data-indicated="true"/);
  assert.doesNotMatch(html, /data-tab-value="GBP"[^>]*data-indicated="true"/);
  assert.match(html, /ds-tone-chip--success[^>]*>Configured<\/span>/);
  assert.match(html, /settings-bank-fields__wide[^>]*>[\s\S]*?name="EUR-address"/);

  // Unconfigured tab shows "Not configured".
  const gbpHtml = renderToStaticMarkup(h(PaymentSettingsCard, { initial: PAYMENT, initialBank: "GBP" }));
  assert.match(gbpHtml, /ds-tone-chip--neutral[^>]*>Not configured<\/span>/);

  // Single save payload includes edits from multiple tabs (EUR, EUR:swift with intermediary, and newly edited GBP) while sending null for untouched currencies.
  const blank: BankDetails = { accountName: "", bankName: "", accountNumber: "", routing: "", address: "", intermediaryBank: "", intermediaryBic: "" };
  const banks: Record<string, BankDetails> = Object.fromEntries(BANK_KEYS.map(key => [key, { ...blank }]));
  banks.EUR = { ...SEPA, intermediaryBank: "Should Be Stripped" };
  banks[EUR_SWIFT] = { ...SWIFT };
  banks.GBP = { ...blank, accountName: "FXP UK", bankName: "Example UK Bank", accountNumber: "00000001", routing: "00-00-00", address: "London" };

  assert.equal(isBankConfigured("EUR", banks.EUR), true);
  assert.equal(isBankConfigured(EUR_SWIFT, banks[EUR_SWIFT]), true);
  assert.equal(isBankConfigured("GBP", banks.GBP), true);
  assert.equal(isBankConfigured("USD", banks.USD), false);

  const payload = paymentSavePayload({
    flow: true,
    banks,
    video: " https://player.vimeo.com/video/123 ",
    firstWeek: "",
    guide: "https://portal.example.test/guide.mp4",
  });
  assert.deepEqual(Object.keys(payload.banks), [...BANK_KEYS]);
  assert.equal(payload.banks.EUR?.accountName, "Sandbox Business");
  assert.equal(payload.banks.EUR?.intermediaryBank, undefined, "intermediary fields stripped from non-SWIFT accounts");
  assert.equal(payload.banks[EUR_SWIFT]?.intermediaryBank, "Example Intermediary SA");
  assert.equal(payload.banks[EUR_SWIFT]?.intermediaryBic, "EXAMPFRPP");
  assert.equal(payload.banks.GBP?.accountName, "FXP UK");
  assert.equal(payload.banks.USD, null);
  assert.equal(payload.welcomeVideoUrl, "https://player.vimeo.com/video/123");
  assert.equal(payload.firstWeekVideoUrl, null);
  assert.equal(payload.filmingGuideVideoUrl, "https://portal.example.test/guide.mp4");
});

test("SettingsPasswordForm renders a 2-column FieldGrid and secondary submit button", () => {
  const html = renderToStaticMarkup(h(SettingsPasswordForm));
  assert.match(html, /class="ds-field-grid"/);
  assert.match(html, /name="newPassword"/);
  assert.match(html, /name="confirmPassword"/);
  assert.match(html, /class="btn btn-secondary"[^>]*type="submit"[^>]*>Change password<\/button>/);
});
