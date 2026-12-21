import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EUR_ACCOUNT_LABEL, SEPA_COUNTRIES, defaultEurAccount, isSepaCountry } from "../src/lib/sepa";
import { BANK_KEYS, EUR_SWIFT, RECEIVED_IN, WISE_OR_REVOLUT, bankBlocks, bankDetailsSchema, bankRows, eurAccountFor, settlementCurrency } from "../src/lib/payment-plan";
import type { BankDetails } from "../src/lib/payment-plan";
import { PAY_ELSEWHERE_LINE, buildSnapshot, valuesFor } from "../src/lib/letter-fields";
import type { LetterPlanRow, LetterValues } from "../src/lib/letter-fields";
import { SETUP_INVITE_INTRO, letterLines, letterMail, proofRejectedMail, welcomePackMail, youreInMail } from "../src/lib/payment-flow-mail";
import { PaymentScreenView } from "../src/components/payment-screen";
import { PaymentSettingsCard } from "../src/components/payment-settings-card";
import { SWIFT_NEEDS_SEPA, paymentSettingsRoute, readPaymentSettings } from "../src/server/payment-flow";
import type { FlowDeps, PaymentScreen, PaymentSettings } from "../src/server/payment-flow";
import { openPortalDb } from "./portal-db";

/*
 * Issue #428 (PRD "collect EUR (SEPA + SWIFT) and GBP in Airwallex, remove the Revolut tag card"): the SEPA country list and the default EUR account, the two EUR tabs on the
 * payment screen, the letter's one account with the "Paying from elsewhere?" line, Payment settings with and without the SWIFT account, and no Revolut for players except the
 * trouble-panel line. Every bank value here is fictional; never a real account.
 */
// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React (see payment-flow-wording.test.ts).
Object.assign(globalThis, { React });

const SEPA: BankDetails = { accountName: "Example Payee Ltd", bankName: "Example SEPA Bank", accountNumber: "NL00TEST0000000000", routing: "TESTNL00", address: "1 Example Street, Amsterdam" };
const SWIFT: BankDetails = { accountName: "Example Payee Ltd", bankName: "Example Receiving Bank", accountNumber: "DK00TEST0000000000", routing: "TESTDK00", address: "",
  intermediaryBank: "Example Intermediary SA", intermediaryBic: "TESTLU00" };
/** The SWIFT account without its intermediary BIC (an empty field is not stored). */
const withoutBic = (): BankDetails => Object.fromEntries(Object.entries(SWIFT).filter(([key]) => key !== "intermediaryBic")) as BankDetails;
const GBP: BankDetails = { accountName: "Example Payee Ltd", bankName: "Example UK Bank", accountNumber: "00000000", routing: "00-00-00", address: "" };

/* ---------- The SEPA list and the default account ---------- */

test("the SEPA list: the EPC's 41 countries and the territories with their own code; SEPA countries open on SEPA, every other country on SWIFT", () => {
  for (const code of ["IE", "de", "fr", "es", "it", "nl", "pt", "pl", "se", "dk", "is", "li", "no", "ch", "gb", "mc", "sm", "va", "ad", "al", "me", "md", "mk", "rs", "gi", "gg", "je", "im", "ax", "re"])
    assert.ok(isSepaCountry(code), code);
  for (const code of ["us", "ca", "au", "nz", "br", "ng", "ae", "tr", "ua", "xk", "ba", "jp"]) assert.ok(!isSepaCountry(code), code);
  assert.equal(new Set(SEPA_COUNTRIES).size, SEPA_COUNTRIES.length, "no duplicates");
  assert.equal(SEPA_COUNTRIES.length, 41 + 13, "41 countries and 13 territories");
  assert.equal(defaultEurAccount("IE"), "sepa"); assert.equal(defaultEurAccount(" gb "), "sepa");
  assert.equal(defaultEurAccount("US"), "swift"); assert.equal(defaultEurAccount("NG"), "swift");
  assert.equal(defaultEurAccount(""), "sepa", "a plan without a country keeps the one account players had before");
  assert.equal(defaultEurAccount(null), "sepa");
  assert.deepEqual(EUR_ACCOUNT_LABEL, { sepa: "From the EU (SEPA)", swift: "From outside the EU (SWIFT)" });
});

test("the EUR account for a country: SEPA only without a SWIFT account; with both, the default and a second account", () => {
  assert.deepEqual(eurAccountFor({ EUR: SEPA }, "US"), { account: "sepa", details: SEPA, other: false });
  assert.deepEqual(eurAccountFor({ EUR: SEPA, [EUR_SWIFT]: SWIFT }, "US"), { account: "swift", details: SWIFT, other: true });
  assert.deepEqual(eurAccountFor({ EUR: SEPA, [EUR_SWIFT]: SWIFT }, "IE"), { account: "sepa", details: SEPA, other: true });
  assert.equal(eurAccountFor({ [EUR_SWIFT]: SWIFT }, "US"), null, "no SEPA account: no EUR account");
});

test("bank blocks: EUR carries the SWIFT account and the player's route only when both are set; other currencies never do; GBP is the UK default with a rate", () => {
  const input = { settlement: "EUR", rates: { GBP: "0.86" }, amountsMinor: [100000] };
  const one = bankBlocks({ EUR: SEPA, GBP }, { ...input, country: "US" });
  assert.ok(!("swift" in one[0]) && !("route" in one[0]), "one EUR account: as before");
  const us = bankBlocks({ EUR: SEPA, [EUR_SWIFT]: SWIFT, GBP }, { ...input, country: "US" }), ie = bankBlocks({ EUR: SEPA, [EUR_SWIFT]: SWIFT, GBP }, { ...input, country: "IE" });
  assert.deepEqual([us[0].currency, us[0].route, us[0].swift, us[0].details], ["EUR", "swift", SWIFT, SEPA]);
  assert.equal(ie[0].route, "sepa");
  assert.ok(!("swift" in us[1]), "GBP has no second account");
  for (const country of ["GB", "GG", "JE", "IM"]) {
    assert.equal(settlementCurrency(country), "GBP", country);
    assert.deepEqual(bankBlocks({ EUR: SEPA, GBP }, { ...input, settlement: settlementCurrency(country), country }).map(block => [block.currency, block.primary]), [["EUR", false], ["GBP", true]], country);
  }
  assert.deepEqual(BANK_KEYS.slice(0, 2), ["EUR", EUR_SWIFT], "the SWIFT block right after the SEPA one in Payment settings");
});

test("bank details: the intermediary fields are optional, trimmed, and dropped when empty; they show after the five fields", () => {
  const parsed = bankDetailsSchema.safeParse({ ...SWIFT, intermediaryBank: "  Example Intermediary SA ", intermediaryBic: " " });
  assert.ok(parsed.success);
  assert.deepEqual(parsed.data, withoutBic(), "the empty intermediary BIC is dropped, the bank name trimmed");
  assert.deepEqual(bankDetailsSchema.parse(SEPA), SEPA, "details saved before (five fields) parse as they are");
  assert.ok(!bankDetailsSchema.safeParse({ ...SEPA, intermediaryIban: "x" }).success, "no unknown keys");
  assert.deepEqual(bankRows(SWIFT).map(row => row.label), ["Account name", "Bank", "IBAN or account number", "BIC, SWIFT, sort code, routing, BSB or transit", "Intermediary bank", "Intermediary BIC/SWIFT"]);
  assert.deepEqual(bankRows(SEPA).map(row => row.label), ["Account name", "Bank", "IBAN or account number", "BIC, SWIFT, sort code, routing, BSB or transit", "Bank address"]);
});

/* ---------- The payment screen ---------- */

const block = (details: BankDetails, patch: Partial<PaymentScreen["banks"][number]> = {}): PaymentScreen["banks"][number] => ({ currency: "EUR", primary: true, amounts: ["€1,250.00"], details, ...patch });
const screen = (banks: PaymentScreen["banks"], patch: Partial<PaymentScreen> = {}): PaymentScreen => ({
  status: "awaiting_payment", statusLabel: "Awaiting payment", playerText: "Complete your payment", expiresOn: "2026-11-30", expiresText: "November 30, 2026", timed: false, expired: false,
  reopen: null, expiredOn: "", packageLabel: "One Window", windows: "Winter 2027", price: "€1,250.00", standardPrice: "€1,250.00", saving: "€0.00", priceLine: "", split: null,
  banks, reference: "FXP-7K2Q9M", canUpload: true, payInFull: null, amountStillDue: null, sent: { amount: "€1,250.00", onText: null }, rejection: null,
  card: { split: false, invoiceUrl: null, declined: null, returned: false, price: "€1,250.00", reasonLabel: "", requestedText: null }, termsPath: "/terms", second: null, ...patch,
} as PaymentScreen);
const markupOf = (value: PaymentScreen) => renderToStaticMarkup(createElement(PaymentScreenView, { screen: value, playerName: "Test" }));
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
/** The route panels as [tab id, visible, inner markup]. */
const routes = (markup: string) => [...markup.matchAll(/<div class="ds-bank__route" role="tabpanel"([^>]*)>([\s\S]*?)<\/dl><\/div>/g)]
  .map(match => ({ tab: /aria-labelledby="[^"]*-tab-(\w+)"/.exec(match[1])?.[1], visible: !/ hidden=""/.test(match[1]), body: match[2] }));
const selectedTab = () => /<button[^>]*role="tab"[^>]*aria-selected="true"[^>]*>([^<]*)<\/button>/g;

test("payment screen, both EUR accounts: two tabs, an Irish player opens on SEPA, a US player on SWIFT; each tab keeps its copy buttons and the reference", () => {
  for (const [country, route, shown, hidden] of [["IE", "sepa", SEPA, SWIFT], ["US", "swift", SWIFT, SEPA]] as const) {
    const markup = markupOf(screen([block(SEPA, { swift: SWIFT, route })]));
    assert.ok(markup.includes(`>${EUR_ACCOUNT_LABEL.sepa}</button>`) && markup.includes(`>${EUR_ACCOUNT_LABEL.swift}</button>`), `${country}: both tabs`);
    assert.match(markup, /role="tablist" aria-label="Where you pay from"/);
    const selected = [...markup.matchAll(selectedTab())].map(match => match[1]);
    assert.ok(selected.includes(EUR_ACCOUNT_LABEL[route]), `${country} opens on ${route}: ${selected.join(", ")}`);
    const panels = routes(markup);
    assert.deepEqual(panels.map(panel => [panel.tab, panel.visible]), [["sepa", route === "sepa"], ["swift", route === "swift"]], country);
    const open = panels.find(panel => panel.visible)!.body, closed = panels.find(panel => !panel.visible)!.body;
    assert.ok(open.includes(shown.accountNumber) && closed.includes(hidden.accountNumber), "both accounts are in the page; the other tab shows the other");
    for (const panel of panels) for (const label of ["Copy Account name", "Copy Bank", "Copy IBAN or account number"]) assert.ok(panel.body.includes(`aria-label="${label}"`), `${panel.tab}: ${label}`);
    assert.ok(panels.find(panel => panel.tab === "swift")!.body.includes('aria-label="Copy Intermediary BIC/SWIFT"'), "the intermediary rows with their copy buttons");
    assert.ok(markup.includes('aria-label="Copy Payment reference"') && text(markup).includes("FXP-7K2Q9M") && markup.includes('aria-label="Copy amount"'), "the reference and the amount stay above the tabs");
  }
});

test("payment screen, one EUR account: no route tabs, as before", () => {
  const markup = markupOf(screen([block(SEPA)]));
  assert.ok(!markup.includes(EUR_ACCOUNT_LABEL.sepa) && !markup.includes("Where you pay from") && !markup.includes("ds-bank__route"));
  assert.ok(text(markup).includes(SEPA.accountNumber) && markup.includes('aria-label="Copy IBAN or account number"'));
});

test("Pay the rest (a short first payment) shows the EUR tabs too, through the server-rendered bank list", () => {
  const markup = markupOf(screen([block(SEPA, { swift: SWIFT, route: "swift" })], { status: "proof_uploaded", playerText: "Payment sent, we're verifying", canUpload: true }));
  assert.ok(markup.includes("Pay the rest"));
  assert.match(markup, /id="pay-rest-EUR-route-tab-swift"/, "the list's own tab ids");
  assert.deepEqual(routes(markup).map(panel => [panel.tab, panel.visible]), [["sepa", false], ["swift", true]]);
});

/* ---------- The letter ---------- */

const plan = (patch: Partial<LetterPlanRow> = {}): LetterPlanRow => ({
  reference: "FXP-867JRS", package: "two_window", windows: "Summer 2027", payment_option: "full", bt_price_minor: 250000, split_first_minor: null, split_second_minor: null, split_due_date: null,
  first_funds_on: null, offer_expires_on: "2026-11-17", offer_deadline_at: "2026-11-17T18:00:00.000Z", offer_zone: "Europe/London", strategy_call_on: "2026-11-13", letter_goal: "Goal.",
  playing_level: "Semi pro lower", playing_level_detail: "", target_level: "Target.", first_move: "Move.", pathway_text: "Why.", case_study_choice: "a", case_study_name: "Robert",
  case_study_text: "Canada to New Zealand.", case_study_url: "https://stories.example/robert", case_study_match: 1, ...patch,
});
const snapshot = buildSnapshot(plan(), { firstName: "Daniel", issuedOn: "2026-11-13", businessZone: "Europe/London", priceLine: "Price line.", baseUrl: "https://portal.example" });

test("letter, both EUR accounts: How to pay prints only the default account, with the intermediary bank when set, and the Paying from elsewhere line", () => {
  const banks = { EUR: SEPA, [EUR_SWIFT]: SWIFT };
  const us = valuesFor(snapshot, "player", banks, "US") as LetterValues, ie = valuesFor(snapshot, "player", banks, "IE") as LetterValues;
  assert.deepEqual(us.pay?.bank, { ...SWIFT, address: "" }, "US: the SWIFT account only, with its intermediary bank");
  assert.equal(us.pay?.note, "Paying from elsewhere? See your portal for other bank details."); assert.equal(PAY_ELSEWHERE_LINE, us.pay?.note);
  assert.deepEqual(ie.pay?.bank, SEPA, "Ireland: the SEPA account only, no intermediary keys");
  assert.equal(ie.pay?.note, PAY_ELSEWHERE_LINE);
  assert.ok(!JSON.stringify(us).includes(SEPA.accountNumber) && !JSON.stringify(ie).includes(SWIFT.accountNumber), "never both accounts");
});

test("letter, one EUR account: the payload is as before (no note, no intermediary keys), for every country", () => {
  for (const country of ["US", "IE", ""]) {
    const values = valuesFor(snapshot, "player", { EUR: SEPA }, country) as LetterValues;
    assert.deepEqual(values.pay, { currency: "EUR", amount: "€2,500.00", bank: SEPA }, country);
  }
  assert.equal(valuesFor(snapshot, "player", { [EUR_SWIFT]: SWIFT }, "US"), "missing_bank", "a SWIFT account alone is not a EUR account");
  const gbp = { ...snapshot, personalised: { ...snapshot.personalised!, pay: { currency: "GBP", amount: "£2,150.00" } } };
  assert.deepEqual((valuesFor(gbp, "player", { EUR: SEPA, [EUR_SWIFT]: SWIFT, GBP }, "GB") as LetterValues).pay, { currency: "GBP", amount: "£2,150.00", bank: GBP }, "GBP: its own account, no EUR line");
});

/* ---------- Payment settings ---------- */

const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const LORE = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
async function settingsWorld() {
  const { proxy, database, files } = await openPortalDb();
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('revolut:tag', '@fxp-old', '2026-11-01', 'lore')").run();
  const flow: FlowDeps = { database, files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
  const put = async (body: unknown) => {
    const error = console.error; console.error = () => undefined;
    try {
      const response = await paymentSettingsRoute(new Request(`${ORIGIN}/api/settings/payment`, { method: "PUT", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), flow, LORE);
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    } finally { console.error = error; }
  };
  const raw = async (key: string) => (await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(key).first<{ value: string }>())?.value;
  return { proxy, database, put, raw };
}

test("Payment settings: saving without a SWIFT account works as today; with one it stores bank:EUR:swift with the intermediary bank; it is cleared on its own", async () => {
  const w = await settingsWorld();
  try {
    assert.equal((await w.put({ banks: { EUR: SEPA, [EUR_SWIFT]: null, GBP } })).status, 200, "no SWIFT account");
    assert.deepEqual(JSON.parse((await w.raw("bank:EUR"))!), SEPA); assert.equal(await w.raw("bank:EUR:swift"), undefined);
    assert.equal((await w.put({ banks: { EUR: SEPA } })).status, 200, "an older page that sends no SWIFT key");
    assert.equal((await w.put({ banks: { EUR: SEPA, [EUR_SWIFT]: { ...SWIFT, intermediaryBic: "" } } })).status, 200);
    assert.deepEqual(JSON.parse((await w.raw("bank:EUR:swift"))!), withoutBic(), "an empty intermediary field is not stored");
    const settings = await readPaymentSettings(w.database);
    assert.equal(settings.banks[EUR_SWIFT]?.intermediaryBank, "Example Intermediary SA"); assert.deepEqual(settings.banks.EUR, SEPA);
    assert.ok(!("revolutTag" in settings), "the Revolut tag is no longer a setting");
    assert.equal((await w.put({ banks: { [EUR_SWIFT]: null } })).status, 200);
    assert.equal(await w.raw("bank:EUR:swift"), undefined);
  } finally { await w.proxy.dispose(); }
});

test("Payment settings: a SWIFT account without the SEPA one is refused; a Revolut tag from an older page is ignored and the old row is left", async () => {
  const w = await settingsWorld();
  try {
    assert.deepEqual(await w.put({ banks: { EUR: null, [EUR_SWIFT]: SWIFT } }), { status: 400, body: { error: SWIFT_NEEDS_SEPA } });
    assert.deepEqual(await w.put({ banks: { [EUR_SWIFT]: SWIFT } }), { status: 400, body: { error: SWIFT_NEEDS_SEPA } }, "no SEPA account saved yet");
    assert.equal(await w.raw("bank:EUR:swift"), undefined, "nothing saved");
    assert.equal((await w.put({ banks: { EUR: SEPA, [EUR_SWIFT]: SWIFT } })).status, 200);
    assert.deepEqual(await w.put({ banks: { EUR: null } }), { status: 400, body: { error: SWIFT_NEEDS_SEPA } }, "the SEPA account cannot go while the SWIFT one stays");
    assert.match(String((await w.put({ banks: { [EUR_SWIFT]: { ...SWIFT, accountNumber: "" } } })).body.error), /EUR \(SWIFT\) bank details/);
    assert.equal((await w.put({ revolutTag: "@someone" })).status, 200);
    assert.equal(await w.raw("revolut:tag"), "@fxp-old", "revolut:tag is unused and left as it was (no data removal)");
  } finally { await w.proxy.dispose(); }
});

test("Payment settings card: a EUR (SWIFT, international) tab with the intermediary fields after EUR (SEPA); no Revolut tag field", () => {
  const initial: PaymentSettings = { flow: true, banks: { EUR: SEPA, [EUR_SWIFT]: SWIFT }, rates: {}, welcomeVideoUrl: "", firstWeekVideoUrl: "", filmingGuideVideoUrl: "", tolerance: { short_payment_tolerance_percent: 1, short_payment_tolerance_cap_minor: 1500 }, autoConvert: false };
  const sepaMarkup = renderToStaticMarkup(createElement(PaymentSettingsCard, { initial }));
  const sepa = sepaMarkup.indexOf(">EUR (SEPA)<"), swift = sepaMarkup.indexOf(">EUR (SWIFT)<"), gbp = sepaMarkup.indexOf(">GBP<");
  assert.ok(sepa >= 0 && swift > sepa && gbp > swift, "SEPA, then SWIFT, then the other currencies");
  assert.ok(!sepaMarkup.includes('name="EUR-intermediaryBank"'), "the intermediary fields are not on the SEPA tab");
  const swiftMarkup = renderToStaticMarkup(createElement(PaymentSettingsCard, { initial, initialBank: EUR_SWIFT }));
  assert.ok(swiftMarkup.includes("EUR (SWIFT, international)"), "the SWIFT tab keeps its full heading and help copy");
  for (const name of ["EUR:swift-intermediaryBank", "EUR:swift-intermediaryBic", "EUR:swift-bankName", "EUR:swift-address"]) assert.ok(swiftMarkup.includes(`name="${name}"`), name);
  assert.ok(swiftMarkup.includes('value="Example Intermediary SA"'));
  const gbpMarkup = renderToStaticMarkup(createElement(PaymentSettingsCard, { initial, initialBank: "GBP" }));
  assert.ok(!gbpMarkup.includes('name="GBP-intermediaryBank"'), "the intermediary fields are on the SWIFT tab only");
  for (const markup of [sepaMarkup, swiftMarkup, gbpMarkup]) assert.ok(!/revolut/i.test(markup), "no Revolut tag field");
  const empty = renderToStaticMarkup(createElement(PaymentSettingsCard, { initial: { ...initial, banks: {} }, initialBank: EUR_SWIFT }));
  assert.ok(empty.includes('name="EUR:swift-accountName"'), "the SWIFT tab is there to fill when it is empty");
});

/* ---------- Copy check: no Revolut for players except the trouble-panel line ---------- */

test("Revolut: the trouble panel line reads word for word; Record payment still offers received in Revolut", () => {
  assert.equal(WISE_OR_REVOLUT, "Pay with Wise or Revolut: send to the bank details above");
  const help = readFileSync(resolve("src/components/payment-help.tsx"), "utf8");
  assert.ok(help.includes("{WISE_OR_REVOLUT}") && !/RevolutCard|revolut:\/\/|Open Revolut/.test(help));
  assert.deepEqual(RECEIVED_IN.map(item => item.label), ["Airwallex", "Revolut"]);
});

test("Revolut: no player email, letter or screen copy mentions Revolut", () => {
  const letter = { playerName: "Test Player", package: "one_window", windows: "Winter 2027", offerExpiresOn: "2026-11-30", reference: "FXP-7K2Q9M", btPriceMinor: 250000, standardPriceMinor: 263000, savingMinor: 13000,
    splitFirstMinor: 125000, splitSecondMinor: 125000, splitDueDate: null, firstFundsOn: null };
  const mails = [
    ...letterLines({ ...letter, paymentOption: "split" }), SETUP_INVITE_INTRO,
    ...[false, true].flatMap(copy => { const mail = letterMail({ ...letter, paymentOption: "split", to: "p@example.test", copy, baseUrl: ORIGIN }); return [mail.subject, mail.text, mail.html]; }),
    ...[false, true].flatMap(copy => { const mail = youreInMail({ to: "p@example.test", playerName: "Test", copy, baseUrl: ORIGIN, packAttached: !copy }); return [mail.subject, mail.text, mail.html]; }),
    ...[false, true].flatMap(parent => { const mail = welcomePackMail({ to: "p@example.test", playerName: "Test", parent, baseUrl: ORIGIN }); return [mail.subject, mail.text, mail.html]; }),
    ...(() => { const mail = proofRejectedMail({ to: "p@example.test", playerName: "Test", reason: "Amount not found", baseUrl: ORIGIN }); return [mail.subject, mail.text]; })(),
    JSON.stringify(valuesFor(snapshot, "player", { EUR: SEPA, [EUR_SWIFT]: SWIFT }, "US")),
    markupOf(screen([block(SEPA, { swift: SWIFT, route: "swift" })])), markupOf(screen([block(SEPA)], { status: "proof_uploaded", playerText: "Payment sent, we're verifying", canUpload: true })),
  ];
  for (const part of mails) assert.doesNotMatch(part, /revolut/i, part.slice(0, 120));
});

/**
 * The source scan: every "Revolut" in code (comments left out) across the portal and the letter Worker. Each place must be a staff surface (Record payment's "received in Revolut",
 * the Revolut convert task) or the trouble-panel line. A new mention anywhere else fails here, so a player screen, email or letter cannot name Revolut by accident.
 */
const STAFF_OR_ALLOWED: Record<string, RegExp> = {
  "src/lib/payment-plan.ts": /WISE_OR_REVOLUT = "Pay with Wise or Revolut|RECEIVED_IN = \[.*"revolut"|RECEIVED_IN_VALUES = \[.*"revolut"/,
  "src/components/payment-help.tsx": /WISE_OR_REVOLUT/,
  "src/components/payment-plan-review.tsx": /.*/, "src/components/payment-task-list.tsx": /.*/, "src/server/payment-tasks.ts": /.*/,
  // Issue #690: the Funds Received card, its model and the save notice moved out of payment-plan-review.tsx; they are the same staff surface.
  "src/components/proof-funds-card.tsx": /.*/, "src/lib/funds-received.ts": /.*/, "src/lib/review-format.ts": /.*/,
  // Issue #452: `revolutPending` (the staff review's "Waiting for the EUR amount") and `REVOLUT_PENDING` (the funds reviewer's 409 on Funds received) are staff surfaces too.
  "src/server/payment-flow.ts": /revolutConvert|receivedIn === "revolut"|receivedIn: "revolut"|landed in Revolut|revolutPending|REVOLUT_PENDING/,
};
const strip = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, "")).replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1").replace(/\{\s*\}/g, "");
const sources = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? sources(path) : /\.(tsx?|css)$/.test(name) ? [path] : [];
});

test("Revolut: the source scan finds it only on staff surfaces and in the trouble-panel line", () => {
  const root = resolve("."), problems: string[] = [];
  for (const file of [...sources(resolve("src")), ...sources(resolve("../welcome-pdf/src"))]) {
    const name = relative(root, file);
    strip(readFileSync(file, "utf8")).split("\n").forEach((line, index) => {
      if (!/revolut/i.test(line)) return;
      const allowed = STAFF_OR_ALLOWED[name];
      if (!allowed || !allowed.test(line)) problems.push(`${name}:${index + 1}: ${line.trim().slice(0, 140)}`);
    });
  }
  assert.deepEqual(problems, []);
});
