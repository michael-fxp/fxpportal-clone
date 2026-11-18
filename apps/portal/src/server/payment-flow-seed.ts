import { PLAN_STATUSES, TERMS_VERSION, defaultSplit, paymentReference, pricing } from "@/lib/payment-plan";
import { setPasswordSql } from "./credentials";
import { FLOW_SETTING } from "./payment-flow";

/**
 * Local QA only (plan 0108; phase 3's Playwright demo uses it): the SQL that turns the new flow on, stores PLACEHOLDER bank details and FX rates, and makes one signed-in-able player
 * per payment state. Pure: the script `scripts/payment-flow-seed.ts` runs it against the LOCAL database only. Every address ends in .test; nothing reaches GHL or mail.
 */
export const SEED_STATES = ["terms", "awaiting_payment", "awaiting_payment_split", "proof_uploaded", "card_requested", "card_link_sent", "funds_received"] as const;
export type SeedState = typeof SEED_STATES[number];
/** The seeded submission ID: hyphens only, as the /approvals/[id] routes accept (`seed-sub-proof-uploaded`). */
export const seedSubmissionId = (state: SeedState) => `seed-sub-${state.replaceAll("_", "-")}`;
const quoted = (value: string | number | null) => value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`;
/** The seeded player's email for a state: `pay-<state>@example.test`. */
export const seedEmail = (state: SeedState) => `pay-${state.replaceAll("_", "-")}@example.test`;
/** Deterministic 6-character codes so a demo can quote the reference. */
const CODES: Record<SeedState, string> = { terms: "QATERM", awaiting_payment: "QAWAIT", awaiting_payment_split: "QASPLT", proof_uploaded: "QAPRUF", card_requested: "QACRDR", card_link_sent: "QACRDL", funds_received: "QAFUND" };
/** The placeholder Shopify invoice link the Card link sent player sees (not a real invoice). */
export const PLACEHOLDER_INVOICE_URL = "https://example.test/shopify-invoice-placeholder";

export const PLACEHOLDER_BANKS = {
  EUR: { accountName: "FutXPerform (PLACEHOLDER)", bankName: "Local test bank", accountNumber: "DE00 0000 0000 0000 0000 00", routing: "TESTDEFFXXX", address: "Not a real account" },
  USD: { accountName: "FutXPerform (PLACEHOLDER)", bankName: "Local test bank", accountNumber: "000000000", routing: "000000000", address: "Not a real account" },
  GBP: { accountName: "FutXPerform (PLACEHOLDER)", bankName: "Local test bank", accountNumber: "00000000", routing: "00-00-00", address: "Not a real account" },
};
export const PLACEHOLDER_RATES = { USD: "1.08", GBP: "0.85" };

/** Settings: the switch on, placeholder bank details, rates; and the funds reviewer flag on `reviewerEmail` when given (an admin). */
export function seedSettingsSql(now: string, reviewerEmail?: string): string {
  const setting = (key: string, value: string) => `INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES (${quoted(key)}, ${quoted(value)}, ${quoted(now)}, 'seed') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;
  return [
    setting(FLOW_SETTING, "on"),
    ...Object.entries(PLACEHOLDER_BANKS).map(([currency, details]) => setting(`bank:${currency}`, JSON.stringify(details))),
    ...Object.entries(PLACEHOLDER_RATES).map(([currency, rate]) => setting(`fx:${currency}`, rate)),
    ...(reviewerEmail ? [`UPDATE account SET is_funds_reviewer = 1 WHERE email = ${quoted(reviewerEmail)} COLLATE NOCASE AND role = 'admin'`] : []),
  ].join(";\n");
}

/** One player in `state`, active, with the given password hash; the submission and plan rows as the flow leaves them. Repeatable: clears that player first. */
export function seedPlayerSql(state: SeedState, input: { passwordHash: string; now: string; offerExpiresOn: string }): string {
  const email = seedEmail(state), id = `seed-pay-${state}`, submission = seedSubmissionId(state), code = CODES[state], at = input.now;
  const split = state === "awaiting_payment_split", price = pricing(250000), parts = defaultSplit(250000);
  const status = state === "terms" || state === "awaiting_payment" || split ? "awaiting_payment" : state;
  if (!(PLAN_STATUSES as readonly string[]).includes(status)) throw new Error(`Unknown state ${state}`);
  const card = state === "card_requested" || state === "card_link_sent", linkSent = state === "card_link_sent";
  const termsAccepted = state !== "terms", proof = state === "proof_uploaded" || state === "funds_received", funds = state === "funds_received";
  const name = `Pay ${state.replaceAll("_", " ")}`;
  const answers = JSON.stringify({ firstName: "Pay", lastName: state.replaceAll("_", " "), program: "Single Window", respondentRole: "player", playerEmail: email, phoneCountry: "us", whatsappNational: "2025550100", consent: true });
  return [
    ...clearSeedPlayerSql(state).split(";\n"),
    `INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES (${quoted(id)}, ${quoted(name)}, ${quoted(email)}, 1, 'player', 'active', 0, 0)`,
    setPasswordSql(id, input.passwordHash, `seed-pay:${id}`, at).replace(/;$/, ""),
    `INSERT INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, player_account_id, flow_version) VALUES (${quoted(submission)}, ${quoted(at)}, ${quoted(at)}, ${quoted(at)}, ${quoted(email)}, ${quoted(answers)}, '[]', ${quoted(status)}, 1, 'seed', ${quoted(id)}, 2)`,
    `INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, split_first_minor, split_second_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, activated_at, terms_accepted_at, terms_version, funds_received_at, first_funds_on, paid_in_full_card, created_at, updated_at)
      VALUES (${quoted(submission)}, ${quoted(code)}, ${quoted(paymentReference(code))}, 'one_window', 'Winter 2027', ${quoted(split ? "split" : "full")}, ${price.btMinor}, ${price.standardMinor}, ${price.savingMinor}, ${split ? parts.firstMinor : "NULL"}, ${split ? parts.secondMinor : "NULL"}, ${quoted(input.offerExpiresOn)}, ${quoted(split ? "GB" : "US")}, ${quoted(split ? "GBP" : "USD")},
        'Pat Payer', 'payer@example.test', '+12025550101', ${quoted(at)}, ${termsAccepted ? quoted(at) : "NULL"}, ${termsAccepted ? quoted(TERMS_VERSION) : "NULL"}, ${funds ? quoted(at) : "NULL"}, ${funds ? quoted(at.slice(0, 10)) : "NULL"}, ${card ? 1 : 0}, ${quoted(at)}, ${quoted(at)})`,
    ...(card ? [`INSERT INTO card_requests (id, submission_id, reason, tick_terms, tick_cardholder, requested_at${linkSent ? ", action, acted_at, acted_by, first_action_at, invoice_url, invoice_sent_at" : ""}) VALUES (${quoted(`seed-cr-${state}`)}, ${quoted(submission)}, 'fees', 1, 1, ${quoted(at)}${linkSent ? `, 'approved', ${quoted(at)}, 'seed', ${quoted(at)}, ${quoted(PLACEHOLDER_INVOICE_URL)}, ${quoted(at)}` : ""})`] : []),
    ...(proof ? [`INSERT INTO plan_payments (id, submission_id, seq, uploaded_at, created_at${funds ? ", method, amount_minor, received_on, recorded_at, checked_at" : ""}) VALUES (${quoted(`seed-pp-${state}`)}, ${quoted(submission)}, 1, ${quoted(at)}, ${quoted(at)}${funds ? `, 'bank_transfer', ${price.btMinor}, ${quoted(at.slice(0, 10))}, ${quoted(at)}, ${quoted(at)}` : ""})`] : []),
    `INSERT INTO plan_events (id, submission_id, at, kind, detail_json) VALUES (${quoted(`seed-ev-${state}`)}, ${quoted(submission)}, ${quoted(at)}, 'setup_saved', '{"seed":true}')`,
  ].join(";\n");
}

/** Removes only what `seedPlayerSql` made for that state. */
export function clearSeedPlayerSql(state: SeedState): string {
  const id = `seed-pay-${state}`, submission = seedSubmissionId(state), legacy = `seed-sub-${state}`;
  return [
    // Rows from the first seed version used underscores in the submission ID.
    ...(legacy !== submission ? [`DELETE FROM plan_events WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM plan_payments WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM payment_plans WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM onboarding_submissions WHERE id = ${quoted(legacy)}`] : []),
    `DELETE FROM plan_events WHERE submission_id = ${quoted(submission)}`, `DELETE FROM card_requests WHERE submission_id = ${quoted(submission)}`, `DELETE FROM plan_payments WHERE submission_id = ${quoted(submission)}`, `DELETE FROM payment_plans WHERE submission_id = ${quoted(submission)}`,
    `DELETE FROM notifications WHERE account_id = ${quoted(id)}`, `DELETE FROM onboarding_submissions WHERE id = ${quoted(submission)}`, `DELETE FROM credential WHERE userId = ${quoted(id)}`, `DELETE FROM session WHERE userId = ${quoted(id)}`, `DELETE FROM account WHERE id = ${quoted(id)}`,
  ].join(";\n");
}
