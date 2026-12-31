import { PLAN_STATUSES, TERMS_VERSION, defaultSplit, paymentReference, pricing } from "@/lib/payment-plan";
import { DEFAULT_PATHWAY } from "@/lib/letter-fields";
import { windowsText } from "@/lib/pathway";
import { setPasswordSql } from "./credentials";
import { FLOW_SETTING } from "./payment-flow";
import { PORTAL_ONLY_FLOW_INSERT } from "./portal-only-players";

/**
 * Local QA only (plan 0108; the Playwright demo uses it): the SQL that turns the new flow on, stores PLACEHOLDER bank details and FX rates, and makes one signed-in-able player
 * per payment state. Pure: the script `scripts/payment-flow-seed.ts` runs it against the LOCAL database only. Every address ends in .test; nothing reaches GHL or mail.
 * Phase 3: every seeded player has a portal-only contact (as setup gives one outside live GHL), so Steps 1 to 5 open at Proof uploaded; the times are set so one call of the cron
 * route shows each reminder and flag; the split states show the second payment; `expired` shows Offer expired; `seedReportSql` adds card requests for the monthly report.
 */
export const SEED_STATES = [
  "terms", "awaiting_payment", "awaiting_payment_split", "expired", "proof_uploaded", "card_requested", "card_link_sent", "funds_received", "funds_received_split", "second_proof_uploaded", "overdue",
] as const;
export type SeedState = typeof SEED_STATES[number];
/** The seeded submission ID: hyphens only, as the /approvals/[id] routes accept (`seed-sub-proof-uploaded`). */
export const seedSubmissionId = (state: SeedState) => `seed-sub-${state.replaceAll("_", "-")}`;
/** The seeded player's portal-only contact. */
export const seedContactId = (state: SeedState) => `skipped-seed-${state.replaceAll("_", "-")}`;
const quoted = (value: string | number | null) => value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`;
/** The seeded player's email for a state: `pay-<state>@example.test`. */
export const seedEmail = (state: SeedState) => `pay-${state.replaceAll("_", "-")}@example.test`;
/** Deterministic 6-character codes so a demo can quote the reference. */
const CODES: Record<SeedState, string> = {
  terms: "QATERM", awaiting_payment: "QAWAIT", awaiting_payment_split: "QASPLT", expired: "QAEXPD", proof_uploaded: "QAPRUF", card_requested: "QACRDR", card_link_sent: "QACRDL",
  funds_received: "QAFUND", funds_received_split: "QAFNDS", second_proof_uploaded: "QASCND", overdue: "QAOVRD",
};
/** The placeholder Shopify invoice link the Card link sent player sees (not a real invoice). */
export const PLACEHOLDER_INVOICE_URL = "https://example.test/shopify-invoice-placeholder";

export const PLACEHOLDER_BANKS = {
  EUR: { accountName: "FUTXPERFORM (PLACEHOLDER)", bankName: "Local test bank", accountNumber: "DE00 0000 0000 0000 0000 00", routing: "TESTDEFFXXX", address: "Not a real account" },
  USD: { accountName: "FUTXPERFORM (PLACEHOLDER)", bankName: "Local test bank", accountNumber: "000000000", routing: "000000000", address: "Not a real account" },
  GBP: { accountName: "FUTXPERFORM (PLACEHOLDER)", bankName: "Local test bank", accountNumber: "00000000", routing: "00-00-00", address: "Not a real account" },
};
export const PLACEHOLDER_RATES = { USD: "1.08", GBP: "0.85" };

/**
 * Settings: the switch on, placeholder bank details, rates; and the funds reviewer and VAT reviewer (issue #176) flags on `reviewerEmail` when given (an admin). Issue #344: that
 * admin is also the funds approver (Senior Developer default: the seeded admin is the approver on staging).
 */
export function seedSettingsSql(now: string, reviewerEmail?: string): string {
  const setting = (key: string, value: string) => `INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES (${quoted(key)}, ${quoted(value)}, ${quoted(now)}, 'seed') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;
  return [
    setting(FLOW_SETTING, "on"),
    ...Object.entries(PLACEHOLDER_BANKS).map(([currency, details]) => setting(`bank:${currency}`, JSON.stringify(details))),
    ...Object.entries(PLACEHOLDER_RATES).map(([currency, rate]) => setting(`fx:${currency}`, rate)),
    ...(reviewerEmail ? [`UPDATE account SET is_funds_reviewer = 1, is_vat_reviewer = 1 WHERE email = ${quoted(reviewerEmail)} COLLATE NOCASE AND role = 'admin'`,
      `UPDATE account SET is_funds_approver = 1 WHERE email = ${quoted(reviewerEmail)} COLLATE NOCASE AND role = 'admin'`] : []),
  ].join(";\n");
}

/**
 * The first funds reviewer on staging or production (review item 1): the route lets only a funds reviewer grant the flag, so the first one comes from here
 * (`pnpm --filter @fxp/portal funds-reviewer:bootstrap --email <admin email> --env staging|production`). One statement: it sets the flag on that active admin only while no
 * active funds reviewer exists, so it cannot be used to add a second one. Later reviewers are granted on the user page by an existing reviewer.
 */
/**
 * Issue #344: the first funds approver (`funds-reviewer:bootstrap --approver`). The same rule: it sets the flag on that active admin, who must already be a funds reviewer, only
 * while no active funds approver exists. Later changes are made on the user page by the approver.
 */
export function bootstrapFundsApproverSql(email: string): string {
  return `UPDATE account SET is_funds_approver = 1, updatedAt = CURRENT_TIMESTAMP WHERE email = ${quoted(email.trim().toLowerCase())} COLLATE NOCASE AND role = 'admin' AND status = 'active' AND is_funds_reviewer = 1
    AND NOT EXISTS (SELECT 1 FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1 AND is_funds_approver = 1)`;
}
export function bootstrapFundsReviewerSql(email: string): string {
  return `UPDATE account SET is_funds_reviewer = 1, updatedAt = CURRENT_TIMESTAMP WHERE email = ${quoted(email.trim().toLowerCase())} COLLATE NOCASE AND role = 'admin' AND status = 'active'
    AND NOT EXISTS (SELECT 1 FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1)`;
}

const DAY = 86_400_000;
const shift = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY).toISOString();
/**
 * Each state's shape. Times are relative to `now`, so one cron call shows the jobs: Awaiting payment (link 26 hours ago: the 1-day reminder), the split (4 days: the 3-day reminder),
 * Card requested (13 hours, offer ends today: the 12-hour card flag, the 24-hour expiry reminder and the closer flag), Proof uploaded (25 hours: the 24-hour check flag), the split at
 * Funds received (first funds 38 days ago: the 7-day second-payment reminder), the second proof (2 days: its own check flag) and Overdue (first funds 47 days ago: the overdue flag).
 */
type Shape = { status: string; split: boolean; terms: boolean; inviteDaysAgo: number; expiresInDays?: number; card?: "requested" | "link"; cardHoursAgo?: number; proofDaysAgo?: number; firstFundsDaysAgo?: number; secondProofDaysAgo?: number };
const SHAPES: Record<SeedState, Shape> = {
  terms: { status: "awaiting_payment", split: false, terms: false, inviteDaysAgo: 0.1 },
  awaiting_payment: { status: "awaiting_payment", split: false, terms: true, inviteDaysAgo: 26 / 24 },
  awaiting_payment_split: { status: "awaiting_payment", split: true, terms: true, inviteDaysAgo: 4 },
  expired: { status: "awaiting_payment", split: false, terms: true, inviteDaysAgo: 10, expiresInDays: -1 },
  proof_uploaded: { status: "proof_uploaded", split: false, terms: true, inviteDaysAgo: 2, proofDaysAgo: 25 / 24 },
  card_requested: { status: "card_requested", split: false, terms: true, inviteDaysAgo: 2, expiresInDays: 0, card: "requested", cardHoursAgo: 13 },
  card_link_sent: { status: "card_link_sent", split: false, terms: true, inviteDaysAgo: 2, card: "link", cardHoursAgo: 20 },
  funds_received: { status: "funds_received", split: false, terms: true, inviteDaysAgo: 5, proofDaysAgo: 4, firstFundsDaysAgo: 3 },
  funds_received_split: { status: "funds_received", split: true, terms: true, inviteDaysAgo: 41, proofDaysAgo: 39, firstFundsDaysAgo: 38 },
  second_proof_uploaded: { status: "funds_received", split: true, terms: true, inviteDaysAgo: 37, proofDaysAgo: 35, firstFundsDaysAgo: 34, secondProofDaysAgo: 2 },
  overdue: { status: "funds_received", split: true, terms: true, inviteDaysAgo: 50, proofDaysAgo: 48, firstFundsDaysAgo: 47 },
};

/**
 * One player in `state`, active, with the given password hash; the submission, plan and contact rows as the flow leaves them. Repeatable: clears that player first.
 * `offerExpiresOn` is the default expiry (the expired and card-requested states move it). `closerEmail` makes that account the closer (the closer flag goes to them).
 */
export function seedPlayerSql(state: SeedState, input: { passwordHash: string; now: string; offerExpiresOn: string; closerEmail?: string }): string {
  const email = seedEmail(state), id = `seed-pay-${state}`, submission = seedSubmissionId(state), code = CODES[state], at = input.now, shape = SHAPES[state];
  if (!(PLAN_STATUSES as readonly string[]).includes(shape.status)) throw new Error(`Unknown state ${state}`);
  const split = shape.split, price = pricing(250000), parts = defaultSplit(250000), funds = shape.firstFundsDaysAgo !== undefined;
  const expires = shape.expiresInDays === undefined ? input.offerExpiresOn : shift(at, shape.expiresInDays).slice(0, 10);
  const invite = shift(at, -shape.inviteDaysAgo), fundsAt = funds ? shift(at, -shape.firstFundsDaysAgo!) : null;
  const name = `Pay ${state.replaceAll("_", " ")}`;
  const answers = JSON.stringify({ firstName: "Pay", lastName: state.replaceAll("_", " "), program: "Single Window", respondentRole: "player", playerEmail: email, phoneCountry: "us", whatsappNational: "2025550100", consent: true });
  const closer = input.closerEmail ? `(SELECT id FROM account WHERE email = ${quoted(input.closerEmail)} COLLATE NOCASE LIMIT 1)` : "NULL";
  const card = shape.card, cardAt = card ? shift(at, -(shape.cardHoursAgo ?? 1) / 24) : null;
  const payment = (seq: 1 | 2, daysAgo: number, recorded: boolean, amount: number) => {
    const uploaded = shift(at, -daysAgo);
    return `INSERT INTO plan_payments (id, submission_id, seq, uploaded_at, created_at${recorded ? ", method, amount_minor, received_on, recorded_at, checked_at" : ""}) VALUES (${quoted(`seed-pp-${state.replace(/_/g, "-")}-${seq}`)}, ${quoted(submission)}, ${seq}, ${quoted(uploaded)}, ${quoted(uploaded)}${recorded ? `, 'bank_transfer', ${amount}, ${quoted(fundsAt!.slice(0, 10))}, ${quoted(fundsAt!)}, ${quoted(fundsAt!)}` : ""})`;
  };
  return [
    ...clearSeedPlayerSql(state).split(";\n"),
    `INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES (${quoted(id)}, ${quoted(name)}, ${quoted(email)}, 1, 'player', 'active', 0, 0)`,
    setPasswordSql(id, input.passwordHash, `seed-pay:${id}`, at).replace(/;$/, ""),
    `INSERT INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, submitted_by_user_id, player_account_id, ghl_contact_id, flow_version) VALUES (${quoted(submission)}, ${quoted(invite)}, ${quoted(invite)}, ${quoted(at)}, ${quoted(email)}, ${quoted(answers)}, '[]', ${quoted(shape.status)}, 1, 'seed', ${closer}, ${quoted(id)}, ${quoted(seedContactId(state))}, 2)`,
    `INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, split_first_minor, split_second_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, activated_at, letter_sent_at, invite_sent_at, terms_accepted_at, terms_version, funds_received_at, first_funds_on, paid_in_full_card, welcome_sent_at, created_at, updated_at)
      VALUES (${quoted(submission)}, ${quoted(code)}, ${quoted(paymentReference(code))}, 'one_window', 'Winter 2027', ${quoted(split ? "split" : "full")}, ${price.btMinor}, ${price.standardMinor}, ${price.savingMinor}, ${split ? parts.firstMinor : "NULL"}, ${split ? parts.secondMinor : "NULL"}, ${quoted(expires)}, ${quoted(split ? "GB" : "US")}, ${quoted(split ? "GBP" : "USD")},
        'Pat Payer', 'payer@example.test', '+12025550101', ${quoted(invite)}, ${quoted(invite)}, ${quoted(invite)}, ${shape.terms ? quoted(invite) : "NULL"}, ${shape.terms ? quoted(TERMS_VERSION) : "NULL"}, ${quoted(fundsAt)}, ${fundsAt ? quoted(fundsAt.slice(0, 10)) : "NULL"}, ${card ? 1 : 0}, ${quoted(fundsAt)}, ${quoted(invite)}, ${quoted(at)})`,
    ...(split ? [`INSERT INTO payment_plan_extras(submission_id, second_due_six_weeks) VALUES (${quoted(submission)}, 1)`] : []),
    // The portal-only contact (the Players row), as setup makes one outside live GHL.
    PORTAL_ONLY_FLOW_INSERT.replace("s.id = ?", `s.id = ${quoted(submission)}`),
    ...(card ? [`INSERT INTO card_requests (id, submission_id, reason, tick_terms, tick_cardholder, requested_at${card === "link" ? ", action, acted_at, acted_by, first_action_at, invoice_url, invoice_sent_at" : ""}) VALUES (${quoted(`seed-cr-${state}`)}, ${quoted(submission)}, 'fees', 1, 1, ${quoted(cardAt!)}${card === "link" ? `, 'approved', ${quoted(at)}, 'seed', ${quoted(at)}, ${quoted(PLACEHOLDER_INVOICE_URL)}, ${quoted(at)}` : ""})`] : []),
    ...(shape.proofDaysAgo !== undefined ? [payment(1, shape.proofDaysAgo, funds, split ? parts.firstMinor : price.btMinor)] : []),
    ...(shape.secondProofDaysAgo !== undefined ? [payment(2, shape.secondProofDaysAgo, false, parts.secondMinor)] : []),
    // Issue #176: a player past the payment has sent the invoice details, so the seeded player lands on the work steps (placeholder address, never real).
    ...(["proof_uploaded", "funds_received"].includes(shape.status) ? [`INSERT INTO invoice_details (submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at) VALUES (${quoted(submission)}, ${quoted(id)}, ${quoted(name)}, '1 Placeholder Street', 'Testville', '00000', ${quoted(split ? "GB" : "US")}, ${quoted(email)}, 'seed', ${quoted(invite)})`] : []),
    `INSERT INTO plan_events (id, submission_id, at, kind, detail_json) VALUES (${quoted(`seed-ev-${state}`)}, ${quoted(submission)}, ${quoted(invite)}, 'setup_saved', '{"seed":true}')`,
  ].join(";\n");
}

/** Removes only what `seedPlayerSql` made for that state, and the sends the jobs claimed for it. */
export function clearSeedPlayerSql(state: SeedState): string {
  const id = `seed-pay-${state}`, submission = seedSubmissionId(state), legacy = `seed-sub-${state}`;
  return [
    // Rows from the first seed version used underscores in the submission ID.
    ...(legacy !== submission ? [`DELETE FROM plan_events WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM plan_payments WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM due_date_requests WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM player_goals WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM plan_pathway WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM plan_letter_answers WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM letter_files WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM payment_plan_extras WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM upgrade_offers WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM plan_versions WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM membership_upgrade_requests WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM payment_tasks WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM airwallex_deposits WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM plan_change_approvals WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM payment_plans WHERE submission_id = ${quoted(legacy)}`, `DELETE FROM onboarding_submissions WHERE id = ${quoted(legacy)}`] : []),
    `DELETE FROM scheduled_sends WHERE key LIKE ${quoted(`%:${submission}%`)} OR key IN (SELECT 'flag:check:' || id FROM plan_payments WHERE submission_id = ${quoted(submission)}) OR key IN (SELECT 'flag:funds:' || id FROM plan_payments WHERE submission_id = ${quoted(submission)}) OR key IN (SELECT 'flag:card:' || id FROM card_requests WHERE submission_id = ${quoted(submission)})`,
    `DELETE FROM player_tasks WHERE submission_id = ${quoted(submission)}`, `DELETE FROM plan_invoices WHERE submission_id = ${quoted(submission)}`, `DELETE FROM invoice_details WHERE submission_id = ${quoted(submission)}`, `DELETE FROM plan_billing WHERE submission_id = ${quoted(submission)}`, `DELETE FROM plan_events WHERE submission_id = ${quoted(submission)}`, `DELETE FROM card_requests WHERE submission_id = ${quoted(submission)}`, `DELETE FROM plan_payments WHERE submission_id = ${quoted(submission)}`, `DELETE FROM due_date_requests WHERE submission_id = ${quoted(submission)}`, `DELETE FROM player_goals WHERE submission_id = ${quoted(submission)}`, `DELETE FROM plan_pathway WHERE submission_id = ${quoted(submission)}`, `DELETE FROM plan_letter_answers WHERE submission_id = ${quoted(submission)}`, `DELETE FROM letter_files WHERE submission_id = ${quoted(submission)}`, `DELETE FROM payment_plan_extras WHERE submission_id = ${quoted(submission)}`, `DELETE FROM upgrade_offers WHERE submission_id = ${quoted(submission)}`, `DELETE FROM plan_versions WHERE submission_id = ${quoted(submission)}`, `DELETE FROM membership_upgrade_requests WHERE submission_id = ${quoted(submission)}`, `DELETE FROM payment_tasks WHERE submission_id = ${quoted(submission)}`, `DELETE FROM airwallex_deposits WHERE submission_id = ${quoted(submission)}`, `DELETE FROM plan_change_approvals WHERE submission_id = ${quoted(submission)}`, `DELETE FROM payment_plans WHERE submission_id = ${quoted(submission)}`,
    `DELETE FROM player_contacts WHERE contact_id = ${quoted(seedContactId(state))}`,
    `DELETE FROM notifications WHERE account_id = ${quoted(id)}`, `DELETE FROM onboarding_submissions WHERE id = ${quoted(submission)}`, `DELETE FROM credential WHERE userId = ${quoted(id)}`, `DELETE FROM session WHERE userId = ${quoted(id)}`, `DELETE FROM account WHERE id = ${quoted(id)}`,
  ].join(";\n");
}

/**
 * Report data (criterion 19): card requests this month with no player account. Nigeria has three "My bank doesn't allow international transfers" requests (two approved, one declined)
 * and one "fees"; Great Britain one "prefer card". Repeatable: clears its rows first.
 */
export const REPORT_ROWS = [
  { n: 1, country: "NG", reason: "no_international", outcome: "approved" }, { n: 2, country: "NG", reason: "no_international", outcome: "approved" },
  { n: 3, country: "NG", reason: "no_international", outcome: "declined" }, { n: 4, country: "NG", reason: "fees", outcome: "open" }, { n: 5, country: "GB", reason: "prefer_card", outcome: "open" },
] as const;
export function seedReportSql(now: string): string {
  const price = pricing(250000);
  return [
    clearSeedReportSql(),
    ...REPORT_ROWS.flatMap(row => {
      const submission = `seed-report-${row.n}`, email = `pay-report-${row.n}@example.test`, code = `QARPT${"ABCDE"[row.n - 1]}`;
      const status = row.outcome === "approved" ? "card_link_sent" : row.outcome === "declined" ? "awaiting_payment" : "card_requested";
      const answers = JSON.stringify({ firstName: "Report", lastName: `${row.country} ${row.n}`, respondentRole: "player", playerEmail: email, consent: true });
      return [
        `INSERT INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, flow_version) VALUES (${quoted(submission)}, ${quoted(now)}, ${quoted(now)}, ${quoted(now)}, ${quoted(email)}, ${quoted(answers)}, '[]', ${quoted(status)}, 1, 'seed', 2)`,
        `INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, activated_at, paid_in_full_card, created_at, updated_at)
          VALUES (${quoted(submission)}, ${quoted(code)}, ${quoted(paymentReference(code))}, 'one_window', 'Winter 2027', 'full', ${price.btMinor}, ${price.standardMinor}, ${price.savingMinor}, ${quoted(shift(now, 7).slice(0, 10))}, ${quoted(row.country)}, 'EUR', 'Report Payer', ${quoted(email)}, '+2348000000000', ${quoted(now)}, ${row.outcome === "declined" ? 0 : 1}, ${quoted(now)}, ${quoted(now)})`,
        `INSERT INTO card_requests (id, submission_id, reason, tick_terms, tick_cardholder, requested_at, action, acted_at, first_action_at, decline_reason, invoice_url, invoice_sent_at, closed_at) VALUES (${quoted(`seed-report-cr-${row.n}`)}, ${quoted(submission)}, ${quoted(row.reason)}, 1, 1, ${quoted(now)},
          ${row.outcome === "open" ? "NULL" : quoted(row.outcome)}, ${row.outcome === "open" ? "NULL" : quoted(now)}, ${row.outcome === "open" ? "NULL" : quoted(now)}, ${row.outcome === "declined" ? "'Seeded decline'" : "NULL"}, ${row.outcome === "approved" ? quoted(PLACEHOLDER_INVOICE_URL) : "NULL"}, ${row.outcome === "approved" ? quoted(now) : "NULL"}, ${row.outcome === "declined" ? quoted(now) : "NULL"})`,
      ];
    }),
  ].join(";\n");
}
export function clearSeedReportSql(): string {
  return ["scheduled_sends:key", "card_requests", "plan_events", "payment_plans", "onboarding_submissions:id"].map(target => {
    const [table, column = "submission_id"] = target.split(":");
    return table === "scheduled_sends" ? "DELETE FROM scheduled_sends WHERE key LIKE '%:seed-report-%'" : `DELETE FROM ${table} WHERE ${column} LIKE 'seed-report-%'`;
  }).join(";\n");
}

/**
 * Issue #152, local QA only: two PLACEHOLDER case studies (example.test links, never real stories) and the letter fields on the seeded Awaiting payment players, so the
 * personalised Acceptance Letter can be made from seeded data. Their deadline is 18:00 in Europe/London on the seeded expiry date.
 */
export function seedLetterSql(now: string): string {
  const story = (id: string, route: string, pkg: string, name: string, text: string, isDefault: number) =>
    `INSERT OR REPLACE INTO case_studies (id, route_key, package, name, text, url, is_default, created_at, updated_at) VALUES (${quoted(id)}, ${quoted(route)}, ${quoted(pkg)}, ${quoted(name)}, ${quoted(text)}, ${quoted(`https://example.test/stories/${id}`)}, ${isDefault}, ${quoted(now)}, ${quoted(now)})`;
  const letter = (state: SeedState) => `UPDATE payment_plans SET strategy_call_on = ${quoted(now.slice(0, 10))}, letter_goal = 'Play first team men''s football abroad on a paid contract, then step up within two seasons.',
    playing_level = 'Entry Semi Pro', playing_level_detail = 'US college, NCAA Division II', target_level = 'Semi professional first team football in Northern Europe',
    first_move = 'Regular senior minutes and match footage at a level clubs higher up respect', pathway_text = ${quoted(DEFAULT_PATHWAY.two_window)},
    package = 'two_window', windows = ${quoted(windowsText("two_window", "2027-07"))}, route_key = 'north_america_to_oceania', case_study_choice = 'seed-story-robert', case_study_name = 'Robert', case_study_text = 'Canada to the top division in New Zealand.',
    case_study_url = 'https://example.test/stories/seed-story-robert', case_study_match = 1, offer_expires_time = '18:00', offer_zone = 'Europe/London',
    offer_deadline_at = strftime('%Y-%m-%dT18:00:00.000Z', offer_expires_on), letter_issued_on = NULL, letter_snapshot_json = NULL WHERE submission_id = ${quoted(seedSubmissionId(state))}`;
  return [
    story("seed-story-robert", "north_america_to_oceania", "two_window", "Robert", "Canada to the top division in New Zealand.", 1),
    story("seed-story-maya", "north_america_to_europe", "one_window", "Maya", "USA to the second division in Sweden.", 1),
    letter("awaiting_payment"), letter("awaiting_payment_split"),
  ].join(";\n");
}
