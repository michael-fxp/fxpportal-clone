import { actorIdOf, actsAsGuardian, guardianActorLabel } from "@/lib/portal-context";
import { FIRST_WEEK_VIDEO_SETTING, WELCOME_VIDEO_LINK_ERROR, WELCOME_VIDEO_SETTING, httpsVideoUrl } from "@/lib/player-tasks";
import { welcomeLinkUrl } from "@/lib/video-link";
import { FILMING_GUIDE_SETTING, FILMING_GUIDE_URL_ERROR, FILMING_GUIDE_URL_MAX, filmingGuideUrl } from "@/lib/filming-guide";
import { playerDate } from "@/lib/dates";
import { readR3Settings } from "@/lib/r3-settings";
import type { R3Key } from "@/lib/r3-settings";
import { eurTolerance, toleranceAccepts } from "@/lib/payment-tolerance";
import type { ToleranceRule } from "@/lib/payment-tolerance";
import { applicantName, inlineDisposition } from "@/lib/player-approvals";
import { fundsReceivedCvNotice } from "./cv-answers";
import { fundsReceivedShortlistNotice, fundsReceivedVideoNotice } from "./notifications";
import { fundsReceivedTooFewClipsNotice } from "./too-few-clips";
import { mailAllowed } from "@/lib/mail-guard";
import { checkReceiptFile, MAX_UPLOAD_BYTES, RECEIPT_MESSAGES, RECEIPT_TYPES } from "@/lib/receipt";
import type { Mail } from "@/lib/approval-notice";
import type { AppEnvironment } from "@/lib/version";
import {
  BANK_CURRENCIES, EUR_SWIFT, PAYMENT_ONLY, PLAN_STATUSES, TERMS_PATH, isBankKey, bankDetailsSchema, cardReasonLabel, PLAN_STATUS_LABEL, PLAYER_STATUS_TEXT, TERMS_VERSION, amountDueMinor, bankBlocks, euro,
  fullPriceMinor, fxCurrencyFor, invertRate, isPlanStatus, lockRates, lockedRatesOf, methodLabel, moneyMinor, receivedInLabel, nextPlanStatus, offerCurrencyOf, packageLabel, payableCurrencies, paymentReference, planActionSchema, playerGate, priceLine,
  publicCode, quoteMinor, quoteTotalMinor, rateOk, fixedQuotesOf, letterPriceProblem, LETTER_PRICE_PROBLEM_TEXT, receivedEurMinor, scheduleText, secondDueOn, todayIn, dueRule, secondDueText, dueDateRequestSchema, pickBounds, pickOk, secondPaymentOverdue, addDays, PICK_WHEN, VIDEO_WHEN,
} from "@/lib/payment-plan";
import type { BankBlock, BankCurrency, BankDetails, BankKey, DueRule, LetterPriceProblem, PlanActionBody, PlanStatus, Setup } from "@/lib/payment-plan";
import { SETUP_INVITE_INTRO, cardDeclinedMail, cardLinkMail, cardReturnedMail, fullToSplitTotals, letterMail, planChangedNote, proofRejectedMail, reviewerAlertMail, youreInMail } from "@/lib/payment-flow-mail";
import type { LetterInput, Recipient, VersionTotal } from "@/lib/payment-flow-mail";
import { cardDeclineSentence } from "@/lib/card-decline";
import type { Mailer } from "./approval-notice";
import { acceptanceLetterPdf, pdfBase64 } from "./acceptance-letter";
import { buildSnapshot, deadlineDateText, effectiveDeadlineMs, deadlinePassed, deadlineText, offerDeadlineDay, personalised, playerDeadlineText, reopenDeadline, timedDeadlineText, valuesFor, zoneCity, zonedInstant } from "@/lib/letter-fields";
import type { LetterSources } from "@/lib/letter-fields";
import { INTERNAL_EVENTS_SQL } from "@/lib/internal-events";
import { assignLetterRef, hasStoredLetter, markedVersion, readStoredLetter, storeLetterVersion, storedLetter, versionedLetterName } from "./letter-store";
import { letterFileName } from "@/lib/letter-file-name";
import { letterRefText } from "@/lib/letter-header";
import type { LetterSetup, LetterSnapshot, LetterValues } from "@/lib/letter-fields";
import { OFFER_END_TIME, countryZone } from "@/lib/registration";
import { issueInvitation } from "./player-invite";
import { getOrMintInvitation, isLoginEligible, sendLoginLink } from "./login-link";
import { PARENT_FLAG_TEXT, ensureParentAccount, guardianOf } from "./parent-accounts";
import { offerReopenedMails, paymentRecordedMails, shortPaymentNotices } from "./event-mails";
import { recordReferralReward } from "./referral-rewards";
import { resolveShortPaymentFlags } from "./admin-flags";
import { startsWithSql } from "./sql-text";
import type { Guardian } from "./parent-accounts";
import { extendInvitations } from "./invite-landing";
import { heldDateOf, heldEndMs } from "@/lib/link-expiry";
import type { InviteDeps } from "./player-invite";
import { readCapped } from "./onboarding";
import { requireSameOrigin } from "./security";
import { audit } from "./users";
import { canUseCloserDashboard } from "@/lib/hubs";
import type { GhlConfig } from "./ghl";
import { dueDateStatements, failedGhlWrites, resolveGhlPaymentWrite, retryGhlPaymentWrite, runGhlPaymentWrite } from "./ghl-payment-writes";
import type { FailedGhlWrite } from "./ghl-payment-writes";
import { footageEventOpenSql, videoOpenSql } from "./held-players";
import type { LockedRates } from "@/lib/fx";
import { takeRates } from "./fx-rates";
import { FLOW_SETTING, newFlowEnabled } from "./payment-flow-switch";
import { lockWithFixedPrices } from "./fixed-prices";
import type { FxSource } from "./fx-rates";
import { PHONE_ON_OTHER_CONTACT, SEND, linkFlowContact, noteWhatsapp, requestWhatsapp, skipWhatsapp, whatsappReadiness } from "./payment-flow-contact";
import type { WhatsappCheck, WhatsappResult, WhatsappTemplate } from "./payment-flow-contact";
import { setupInvite, storeInviteLink, withInviteLock } from "./set-password-link";
import { evidenceAttachments, redactMailText, withMailEvidence } from "./player-mail-evidence";
import { emailAlerts } from "@/lib/email-alerts";
import { contactLinkNotice } from "@/lib/contact-link";
import type { ContactLinkNotice } from "@/lib/contact-link";
import type { EmailAlert } from "@/lib/email-alerts";
import { goalsOfRow, goalsView, savedRegions, savedStruggles } from "@/lib/player-goals";
import { parsePassportCountries } from "@/lib/passport-region";
import { linesFor } from "./line-library";
import { pathwayView, targetSentence } from "@/lib/pathway";
import type { PathwayView, PlanPathwayRow } from "@/lib/pathway";
import type { GoalsView, PlayerGoals, PlayerGoalsRow } from "@/lib/player-goals";
import { journeyAssets } from "./journey-assets";
import { claimPackSend, currentPackVersion, hadAutomaticPack, packMissingAlert, packSends, packWaitOver, readCurrentPack, sendWithPack } from "./welcome-pack";
import type { PackSendView, PackState } from "./welcome-pack";
import type { CvActor, CvStoredStatus } from "@/lib/cv";
import type { VideoStatus } from "@/lib/video";
import type { ProviderAnswer } from "./zoho-books";
import type { AirwallexApi } from "./airwallex";
import { invoiceVoidPending, invoiceViews, processInvoices } from "./invoices";
import type { InvoiceDetailsView, InvoiceView, VatView } from "./invoices";
import type { BillingDetails } from "@/lib/billing";
import { vatState } from "@/lib/invoice";
import { onboardStateForSubmission } from "./onboard-by";
import { can } from "@/lib/permissions";
import type { PermissionUser } from "@/lib/permissions";
import { canWithSettings } from "./permissions";
import { tasksForPlan } from "./payment-tasks";
import { secondNow } from "./second-payment";
import { PLAYER_PLAN_CHANGE_REFUSED, openPlanChangeRequest } from "./plan-change-request";
import type { PlanChangeRequestView } from "./plan-change-request";
import type { PaymentTaskView } from "./payment-tasks";

/**
 * The new onboarding payment flow on the server (issue #145, plan 0108, plan 1). The setup rows (saved by onboarding.ts), the activation (Acceptance Letter, account, set-password link),
 * the player's terms and payment screen, the proof upload, and the funds reviewer's actions at /approvals/[id]. Every write is conditional on the status it read, so a stale page or a
 * second click changes nothing. Logs carry an event name only: never bank details, a reference, a file name, an email or an amount. Every email to the player or the payer is written to
 * the evidence log (`plan_events`, kind `email_sent`) with its subject and text.
 */

export type FlowDeps = {
  database: D1Database;
  /** Private R2 bucket for proofs. Without it an upload is refused (503). */
  files?: R2Bucket;
  mailer?: Mailer;
  environment: AppEnvironment;
  testRecipients: readonly string[];
  /** APP_URL, never taken from a request. */
  baseUrl: string;
  /** BUSINESS_TIME_ZONE: the offer expires at the end of its date there. */
  zone: string;
  contact?: string;
  /** Issue #152: the Acceptance Letter PDF from the welcome-pdf Worker (POST /letter), or undefined when it could not be made. Never throws. Without it: the plain letter. */
  letterPdf?: (values: LetterValues) => Promise<Uint8Array | undefined>;
  now?: () => number;
  newId?: () => string;
  /** Finishes background work after the response (`ctx.waitUntil`). Without it the handler waits. */
  defer?: (work: Promise<unknown>) => void;
  /** GHL settings (phase 3): the player's contact and the WhatsApp requests. Without it, or read-only, the contact is portal-only and WhatsApp is stubbed. */
  ghl?: () => Promise<GhlConfig>;
  /** Plan 0109: the payment_flow_v2 switch as it stands now (D1 setting or env). Off: no parent account is made. Without it the D1 setting is read. */
  flowEnabled?: () => Promise<boolean>;
  /** Issue #176: the Zoho Books client, or why there is none. Without it the invoices wait ("unconfigured") and the scheduled job retries them. "disabled" (issue #217): no invoice at all. */
  invoices?: () => Promise<ProviderAnswer>;
  /** Issue #175: the exchange rates (Airwallex in the Worker), taken again when an expired offer is reopened. Without it (tests only) the admin's fx: settings are locked, as in issue #180. */
  fx?: FxSource;
  /** Issue #344, PR B: the Airwallex deposits and conversions. Without it (no credentials) a deposit waits for the 15-minute cron and, after some tries, becomes a task. */
  airwallex?: AirwallexApi;
  /**
   * Issue #225: the Acceptance Letter emails' sender (LETTER_MAIL_FROM, else the mailer's RESEND_MAIL_FROM) and blind copy (LETTER_MAIL_BCC, Jaden; empty: none). Not secrets.
   */
  letterMail?: { from?: string; bcc?: string };
};

/**
 * Issue #225: the sender and BCC of an Acceptance Letter email. The BCC is left out when it is empty or, outside production, when the recipient guard refuses it (the letter still
 * goes to the player). The mailer checks the BCC again (approval-notice.ts).
 */
export function letterSender(deps: Pick<FlowDeps, "letterMail" | "environment" | "testRecipients">): { from?: string; bcc?: string } {
  const from = deps.letterMail?.from?.trim(), bcc = deps.letterMail?.bcc?.trim();
  return { ...(from ? { from } : {}), ...(bcc && mailAllowed(deps.environment, deps.testRecipients, bcc) ? { bcc } : {}) };
}

const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const iso = (ms: number) => new Date(ms).toISOString();
const ID = /^[A-Za-z0-9-]{1,64}$/;
const later = (deps: Pick<FlowDeps, "defer">, work: Promise<unknown>) => deps.defer ? (deps.defer(work), Promise.resolve()) : work;

/* ---------- Settings (item 12, item 13, item 17) ---------- */

// Issue #545: the switch lives in payment-flow-switch.ts (light, for callers that need only the switch); re-exported here for the flow's own callers.
export { FLOW_SETTING, newFlowEnabled } from "./payment-flow-switch";
/**
 * Issue #179: `welcomeVideoUrl` is the welcome video's link as the admin typed it, or "" while it is not set. Issue #428: `banks` holds `bank:<CUR>` by currency and the optional EUR SWIFT
 * account (`bank:EUR:swift`) under `EUR:swift`; the Revolut tag (issue #180) is no longer read (its `revolut:tag` row stays, unused).
 */
/** Issue #227: `firstWeekVideoUrl` is the "Your first week, from Jay" video's embed link (https), or "" while it is not set. */
/** Issue #228: `filmingGuideVideoUrl` is the filming guide video file's link (https, or a path on the portal), or "" while it is not set (the footage gate is off). */
/**
 * Issue #344: `autoConvert` is "Auto convert foreign payments" (`airwallex_auto_convert`, off when unset; stored only until PR B). Only the funds approver changes it, and the tolerance.
 * Issue #594: `tolerance` is the short payment tolerance rule (percent of the amount due and the cap in euros; `lib/payment-tolerance.ts`).
 */
export type PaymentSettings = { flow: boolean; banks: Partial<Record<BankKey, BankDetails>>; rates: Partial<Record<string, string>>; welcomeVideoUrl: string; firstWeekVideoUrl: string; filmingGuideVideoUrl: string;
  tolerance: ToleranceRule; autoConvert: boolean };
export const TOLERANCE_SETTING = "fx_tolerance_minor", TOLERANCE_CAP_SETTING: R3Key = "short_payment_tolerance_cap_minor", AUTO_CONVERT_SETTING = "airwallex_auto_convert";
/** Issue #344: the funds approver may set the cap from €0 to €100 (the Settings card and the payment route). */
export const MAX_TOLERANCE_MINOR = 10000;
/** The tolerance rule now (issue #594). A failed read is the defaults, so a payment is never judged on no setting. */
export const readTolerance = (database: D1Database): Promise<ToleranceRule> => readR3Settings(database);
export { eurTolerance, toleranceAccepts };
export async function readPaymentSettings(database: D1Database): Promise<PaymentSettings> {
  const [{ results }, tolerance] = await Promise.all([
    database.prepare("SELECT key, value FROM portal_settings WHERE key = ? OR key = ? OR key = ? OR key = ? OR key = ? OR key LIKE 'bank:%' OR key LIKE 'fx:%'")
      .bind(FLOW_SETTING, WELCOME_VIDEO_SETTING, FIRST_WEEK_VIDEO_SETTING, FILMING_GUIDE_SETTING, AUTO_CONVERT_SETTING).all<{ key: string; value: string }>(),
    readTolerance(database),
  ]);
  const settings: PaymentSettings = { flow: false, banks: {}, rates: {}, welcomeVideoUrl: "", firstWeekVideoUrl: "", filmingGuideVideoUrl: "", tolerance, autoConvert: false };
  for (const row of results) {
    if (row.key === FLOW_SETTING) settings.flow = row.value === "on";
    else if (row.key === AUTO_CONVERT_SETTING) settings.autoConvert = row.value === "on";
    else if (row.key === WELCOME_VIDEO_SETTING) settings.welcomeVideoUrl = row.value;
    else if (row.key === FIRST_WEEK_VIDEO_SETTING) settings.firstWeekVideoUrl = httpsVideoUrl(row.value) ?? "";
    else if (row.key === FILMING_GUIDE_SETTING) settings.filmingGuideVideoUrl = filmingGuideUrl(row.value) ?? "";
    else if (row.key.startsWith("bank:")) { const currency = row.key.slice(5); if (isBankKey(currency)) try { settings.banks[currency] = JSON.parse(row.value) as BankDetails; } catch { log("payment_bank_setting_invalid"); } }
    else if (row.key.startsWith("fx:") && rateOk(row.value)) settings.rates[row.key.slice(3)] = row.value;
  }
  return settings;
}
export const settingStatement = (database: D1Database, key: string, value: string | null, at: string, by: string) => value === null
  ? database.prepare("DELETE FROM portal_settings WHERE key = ?").bind(key)
  : database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by").bind(key, value, at, by);

/* ---------- Permission (item 23) ---------- */

/** An active admin with the funds reviewer flag, read from the database on every request (like the Player Approver flag). */
export async function isFundsReviewer(database: D1Database, accountId: string): Promise<boolean> {
  return (await database.prepare("SELECT 1 AS ok FROM account WHERE id = ? AND role = 'admin' AND status = 'active' AND is_funds_reviewer = 1").bind(accountId).first()) !== null;
}
/** Issue #506: the refusal when a funds reviewer who is not the funds approver approves a Custom plan. */
export const CUSTOM_APPROVER_ONLY = "Only the funds approver can approve a Custom plan.";
/** Issue #344: the funds approver (Jaden): an active admin who is also a funds reviewer, with the approver flag. Read from the database on every request. */
export async function isFundsApprover(database: D1Database, accountId: string): Promise<boolean> {
  return (await database.prepare("SELECT 1 AS ok FROM account WHERE id = ? AND role = 'admin' AND status = 'active' AND is_funds_reviewer = 1 AND is_funds_approver = 1").bind(accountId).first()) !== null;
}

/* ---------- Evidence log ---------- */

export function eventStatement(database: D1Database, input: { submissionId: string; kind: string; at: string; actor?: string | null; detail?: Record<string, unknown>; newId?: () => string }) {
  return database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?,?,?,?,?,?)")
    .bind((input.newId ?? (() => crypto.randomUUID()))(), input.submissionId, input.at, input.kind, input.actor ?? null, JSON.stringify(input.detail ?? {}));
}
export const record = (deps: FlowDeps, submissionId: string, kind: string, detail: Record<string, unknown> = {}, actor: string | null = null) =>
  eventStatement(deps.database, { submissionId, kind, at: iso((deps.now ?? Date.now)()), actor, detail, newId: deps.newId }).run().then(() => undefined, () => log("payment_event_failed"));

/** Sends one email for a submission and writes it to the evidence log (item 11: every email the portal sends to the player or the payer, with the content). Never throws. */
export async function sendLogged(deps: FlowDeps, submissionId: string, recipient: Recipient, mail: Mail, template: string): Promise<boolean> {
  return await sendLoggedResult(deps, submissionId, recipient, mail, template) === "sent";
}
/** As `sendLogged`, telling a skip (no mailer, mail guard: a retry would not help) from a failed send (the mailer threw: a retry may). The evidence stores the plain-text body only (HTML not stored, by design). */
export async function sendLoggedResult(deps: FlowDeps, submissionId: string, recipient: Recipient, mail: Mail, template: string): Promise<"sent" | "skipped" | "failed"> {
  // Review round 6, item 1: in production a missing mailer is a failure (the step is released and retried), never a delivery. Outside production it is a skip on purpose.
  if (!deps.mailer) {
    log("payment_mail_unconfigured");
    if (deps.environment === "production") { await record(deps, submissionId, "email_failed", { template, recipient, reason: "not_configured" }); return "failed"; }
    await record(deps, submissionId, "email_skipped", { template, recipient, reason: "not_configured" }); return "skipped";
  }
  if (!mailAllowed(deps.environment, deps.testRecipients, mail.to)) { log("payment_mail_refused"); await record(deps, submissionId, "email_skipped", { template, recipient, reason: "mail_guard" }); return "skipped"; }
  try {
    await deps.mailer(mail);
    if (recipient === "player" || recipient === "payer" || recipient === "parent") await record(deps, submissionId, "email_sent", { template, recipient, subject: mail.subject, text: redactMailText(mail.text), attachments: evidenceAttachments(mail) });
    return "sent";
  } catch { log("payment_mail_failed"); await record(deps, submissionId, "email_failed", { template, recipient }); return "failed"; }
}

/* ---------- Setup (saved with the submission, onboarding.ts) ---------- */

/** The insert of the plan row and its first event. Conditional on the submission row, so it goes in only when the submission did. */
export async function planStatements(database: D1Database, input: { submissionId: string; setup: Setup; story?: { name: string; text: string; url: string; match: boolean } | null; at: string; actorId: string; code?: string; fxRates?: LockedRates | null }): Promise<D1PreparedStatement[]> {
  let code = input.code ?? publicCode();
  for (let attempt = 0; attempt < 5 && !input.code; attempt++) {
    if (!(await database.prepare("SELECT 1 FROM payment_plans WHERE public_code = ?").bind(code).first())) break;
    code = publicCode();
  }
  const { setup } = input, split = setup.split, letter = setup.letter, story = input.story ?? null;
  // Issue #180: the rates are locked on the offer when it is made, so every currency on the payment screen shows a price that cannot change. Issue #175: they are the Airwallex rates
  // the caller took (onboarding.ts); a caller without a rate source (tests only) locks the admin's fx: settings, and with none set the rate is fixed on first view, as before.
  const locked = input.fxRates ? JSON.stringify(input.fxRates)
    : await readPaymentSettings(database).then(settings => lockRates(settings.rates, input.at), () => { log("payment_rates_lock_failed"); return null; });
  return [
    database.prepare(`INSERT INTO payment_plans(submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, split_first_minor, split_second_minor,
        split_due_date, split_custom, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, created_at, updated_at,
        strategy_call_on, letter_goal, playing_level, playing_level_detail, target_level, first_move, pathway_text, route_key, case_study_choice, case_study_name, case_study_text, case_study_url,
        case_study_match, offer_expires_time, offer_zone, offer_deadline_at, lead_contact_id, payer_kind, eu_home, expiry_preset, goal_key, target_country, profile_json, vat_state, fx_rates_json,
        price_row_id, price_list_name, price_override, schedule_json, next_due_minor)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND flow_version = 2)`)
      .bind(input.submissionId, code, paymentReference(code), setup.package, setup.windows, setup.paymentOption === "custom" ? "split" : setup.paymentOption, setup.price.btMinor, setup.price.standardMinor, setup.price.savingMinor,
        split?.firstMinor ?? null, split?.secondMinor ?? null, split?.dueDate ?? null, setup.custom ? 1 : 0, setup.offerExpiresOn, setup.country, setup.settlementCurrency,
        setup.payer.name, setup.payer.email, setup.payer.whatsapp, input.at, input.at,
        letter.strategyCallOn, letter.letterGoal, letter.playingLevel, letter.playingLevelDetail || null, letter.targetLevel, null, letter.pathway, letter.route,
        story ? letter.caseStudy : "none", story?.name ?? null, story?.text ?? null, story?.url ?? null, story ? (story.match ? 1 : 0) : null,
        letter.offerExpiresTime, letter.offerZone, iso(letter.deadlineMs), setup.leadContactId, setup.payerKind, setup.euHome, setup.expiryPreset, letter.goal, null,
        JSON.stringify(setup.profile), vatState({ country: setup.country, euHome: setup.euHome }), locked,
        // Issue #174: the price snapshot. A Custom plan stores its schedule; the stored split is its first instalment and the rest, and instalment 2 is payable after the first.
        setup.priceRow?.id ?? null, setup.priceRow?.listName ?? null, setup.override ? 1 : 0, setup.schedule ? JSON.stringify(setup.schedule) : null, setup.schedule?.[1]?.amountMinor ?? null,
        input.submissionId),
    // Issue #758: a registration made from now on has no date picker, and its payment card waits for its own video (`secondNow`). Older ones keep issue #186.
    database.prepare("INSERT INTO payment_plan_extras(submission_id, second_due_after_video, second_due_six_weeks) SELECT ?, 1, 1 WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ?)")
      .bind(input.submissionId, input.submissionId),
    // Issue #686: the closer's optional Billing details, the invoice screen's first source for the payer's address.
    ...(setup.billing ? [database.prepare("INSERT INTO plan_billing(submission_id, street, city, postcode, country, updated_at, updated_by) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ?)")
      .bind(input.submissionId, setup.billing.street, setup.billing.city, setup.billing.postcode, setup.billing.country, input.at, input.actorId, input.submissionId)] : []),
    // Issue #198: the goal, target regions and struggles (staff only; never read by a player page, API, email or letter).
    goalsStatement(database, input.submissionId, letter.goals, input.at, letter),
    // Issue #223: the Pathway section, with the version and the list prices the server worked out.
    pathwayStatement(database, input.submissionId, setup.planPathway, input.at),
    // Issue #334: the pre-call letter fields (countries already tried, the closer's answer to the call question).
    letterAnswersStatement(database, input.submissionId, letter, input.at),
    database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ?)")
      .bind(crypto.randomUUID(), input.submissionId, input.at, "setup_saved", input.actorId, JSON.stringify({ package: setup.package, paymentOption: setup.paymentOption, custom: setup.custom, country: setup.country, priceRowId: setup.priceRow?.id ?? null, priceList: setup.priceRow?.listName ?? null, instalments: setup.schedule?.length ?? null, ...(input.fxRates ? { fxRatesAt: input.fxRates.takenAt, fxSource: input.fxRates.source } : {}) }), input.submissionId),
  ];
}

/**
 * Issue #198: the insert of the plan's goal, target regions and struggles. Conditional on the plan row, like the extras. Issue #200: with the letter opening the closer saved, the
 * "Other" struggle's lines and group, and the review flag (set with an "Other" struggle).
 */
export const goalsStatement = (database: D1Database, submissionId: string, goals: PlayerGoals, at: string, letter?: Pick<LetterSetup, "opening" | "otherLines" | "needsReview">) => database.prepare(`INSERT INTO player_goals(submission_id, move_key, move_other,
    purposes_json, purpose_other, regions_json, struggles_json, struggle_other, created_at, updated_at, letter_opening, other_problem_line, other_fix_line, other_fix_group, needs_review)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ?)`)
  .bind(submissionId, goals.move, goals.moveOther, JSON.stringify(goals.purposes), goals.purposeOther, JSON.stringify(goals.regions), JSON.stringify(goals.struggles), goals.struggleOther, at, at,
    letter?.opening || null, letter?.otherLines?.problemLine ?? null, letter?.otherLines?.fixLine ?? null, letter?.otherLines?.fixGroup ?? 2, letter?.needsReview ? 1 : 0, submissionId);
/**
 * Issue #789: window 2 has no timing now, but `plan_pathway.window2_months` is NOT NULL and takes 6 or 12 only (migration 0060). Every new row holds this placeholder, which means
 * nothing: never read the column. Rows from before keep the timing their closer chose.
 */
const WINDOW2_MONTHS_PLACEHOLDER = 6;
/** Issue #223: the insert of the plan's pathway (one row per plan). Conditional on the plan row, like the goals. An empty `window2_level` is no ideal level (issue #789). */
export const pathwayStatement = (database: D1Database, submissionId: string, pathway: Setup["planPathway"], at: string) => database.prepare(`INSERT INTO plan_pathway(submission_id, commitment,
    proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version, one_window_minor, two_window_minor, created_at, updated_at)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ?)`)
  .bind(submissionId, pathway.commitment, pathway.provenSpender ? 1 : 0, pathway.window1, pathway.window1Level, pathway.window1Why, WINDOW2_MONTHS_PLACEHOLDER, pathway.window2Level, pathway.window2Why,
    pathway.version, pathway.oneWindowMinor, pathway.twoWindowMinor, at, at, submissionId);
/**
 * Issue #334: the upsert of the plan's pre-call letter fields (one row per plan, `plan_letter_answers`). Conditional on the plan row, like the pathway. Blank fields are NULL; a
 * re-save of the plan writes the row again.
 */
export const letterAnswersStatement = (database: D1Database, submissionId: string, letter: Pick<LetterSetup, "countriesTried" | "callAnswer">, at: string) => database.prepare(`INSERT INTO plan_letter_answers(submission_id,
    countries_tried, call_answer, created_at, updated_at) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ?)
    ON CONFLICT(submission_id) DO UPDATE SET countries_tried = excluded.countries_tried, call_answer = excluded.call_answer, updated_at = excluded.updated_at`)
  .bind(submissionId, letter.countriesTried || null, letter.callAnswer || null, at, at, submissionId);
/** Issue #223: the plan's pathway for the staff view, or null for a plan from before the Pathway section. */
export const loadPathwayView = (database: D1Database, submissionId: string) => database.prepare("SELECT * FROM plan_pathway WHERE submission_id = ?").bind(submissionId).first<PlanPathwayRow>()
  .then(row => (row ? pathwayView(row) : null));
/** Issue #200: the staff view adds the saved letter opening, the "Other" struggle's lines and whether it waits for Jaden's review. */
export type GoalsReview = GoalsView & { opening: string | null; otherLines: { problemLine: string; fixLine: string; fixGroup: number } | null; needsReview: boolean };
type GoalsRecord = PlayerGoalsRow & { letter_opening: string | null; other_problem_line: string | null; other_fix_line: string | null; other_fix_group: number | null; needs_review: number | null };
/** Issue #198: the plan's goals for the staff view (admins and the closer who onboarded the player), or null for a plan from before the goal fields. */
export const loadGoalsView = (database: D1Database, submissionId: string) => database.prepare("SELECT * FROM player_goals WHERE submission_id = ?").bind(submissionId).first<GoalsRecord>()
  .then((row): GoalsReview | null => (row ? {
    ...goalsView(goalsOfRow(row)), opening: row.letter_opening ?? null, needsReview: row.needs_review === 1,
    otherLines: row.other_problem_line && row.other_fix_line ? { problemLine: row.other_problem_line, fixLine: row.other_fix_line, fixGroup: row.other_fix_group ?? 2 } : null,
  } : null));

/* ---------- Plan row ---------- */

type PlanRow = {
  submission_id: string; status: string; flow_version: number; player_email: string; answers_json: string; player_account_id: string | null; submitted_by_user_id: string | null; version: number;
  public_code: string; reference: string; package: string; windows: string; payment_option: string; bt_price_minor: number; standard_price_minor: number; saving_minor: number;
  split_first_minor: number | null; split_second_minor: number | null; split_due_date: string | null; split_custom: number; offer_expires_on: string; country: string; settlement_currency: string;
  payer_name: string; payer_email: string; payer_whatsapp: string; split_approved_at: string | null; split_declined_at: string | null; split_decline_reason: string | null; activated_at: string | null;
  letter_sent_at: string | null; invite_sent_at: string | null; terms_accepted_at: string | null; terms_version: string | null; terms_accepted_by: string | null; fx_currency: string | null; fx_rate: string | null; fx_fixed_at: string | null;
  funds_received_at: string | null; first_funds_on: string | null; paid_in_full_card: number; paid_in_full_at: string | null; welcome_sent_at: string | null; activation_failed_at: string | null; welcome_failed_at: string | null;
  parent_account_id: string | null; parent_invite_sent_at: string | null;
  // Issue #152: the letter fields, the timed deadline and the letter snapshot (NULL on a legacy plan).
  strategy_call_on: string | null; letter_goal: string | null; playing_level: string | null; playing_level_detail: string | null; target_level: string | null; first_move: string | null;
  pathway_text: string | null; route_key: string | null; case_study_choice: string | null; case_study_name: string | null; case_study_text: string | null; case_study_url: string | null;
  case_study_match: number | null; offer_expires_time: string | null; offer_zone: string | null; offer_deadline_at: string | null; letter_issued_on: string | null; letter_snapshot_json: string | null;
  // Issue #174: the price snapshot and a Custom schedule (NULL otherwise); next_seq is the later instalment now payable (2 for a plain split), next_due_minor its amount (NULL: split_second_minor).
  price_row_id: string | null; price_list_name: string | null; price_override: number; schedule_json: string | null; next_seq: number; next_due_minor: number | null;
  /** Issue #344: how far below the instalment now payable its recorded total may be and still count (accepted within the tolerance, or overridden); 0 otherwise. */
  next_due_allowance_minor: number;
  // Issue #180: the rates locked on the offer (NULL on an older offer) and the card price of a staff-issued card link.
  fx_rates_json: string | null;
  // Issue #185: the player's one reopen request and the reopen it led to.
  reopen_requested_at: string | null; reopened_at: string | null;
  // Issue #186: the player picks the second date (1 on new plain Split offers), when they picked it, and when the plan became fully paid (`club_outreach_started_at`).
  second_due_pick_required: number; second_due_picked_at: string | null; second_due_picked_by: string | null; club_outreach_started_at: string | null;
  // Issue #758 (`payment_plan_extras`): registered from the video rule, the player's video approval, a funds reviewer's date and the reminders switch.
  second_due_rule: DueRule; video_approved_at: string | null; second_date_set_at: string | null; second_reminders_off_at: string | null;
  // Issue #200: the saved letter opening (player_goals; NULL before #200 or with no goal row).
  letter_opening: string | null;
  // Issue #224: the ticked regions and struggles (player_goals) and the closer form's lead profile (passports), read for the letter snapshot. NULL on older plans.
  goal_regions_json: string | null; goal_struggles_json: string | null; profile_json: string | null;
  // Issue #223: the pathway (plan_pathway; NULL before #223).
  pw_commitment: string | null; pw_proven_spender: number | null; pw_window1: string | null; pw_window1_level: string | null; pw_window1_why: string | null;
  pw_window2_level: string | null; pw_window2_why: string | null; pw_letter_version: string | null; pw_one_window_minor: number | null; pw_two_window_minor: number | null;
  // Issue #334: the pre-call letter fields (plan_letter_answers; NULL without a row).
  la_countries_tried: string | null; la_call_answer: string | null;
};
// D1 returns at most 100 columns and this SELECT has 99: read a new plan fact on its own (as `payEarlyChosenAt` does).
const PLAN_SELECT = `SELECT s.id AS submission_id, s.status, s.flow_version, s.player_email, s.answers_json, s.player_account_id, s.submitted_by_user_id, s.version, p.public_code, p.reference, p.package, p.windows,
  p.payment_option, p.bt_price_minor, p.standard_price_minor, p.saving_minor, p.split_first_minor, p.split_second_minor, p.split_due_date, p.split_custom, p.offer_expires_on, p.country, p.settlement_currency,
  p.payer_name, p.payer_email, p.payer_whatsapp, p.split_approved_at, p.split_declined_at, p.split_decline_reason, p.activated_at, p.letter_sent_at, p.invite_sent_at, p.terms_accepted_at, p.terms_version, x.terms_accepted_by,
  p.fx_currency, p.fx_rate, p.fx_fixed_at, p.funds_received_at, p.first_funds_on, p.paid_in_full_card, p.paid_in_full_at, p.welcome_sent_at, p.activation_failed_at, p.welcome_failed_at,
  p.parent_account_id, p.parent_invite_sent_at,
  p.strategy_call_on, p.letter_goal, p.playing_level, p.playing_level_detail, p.target_level, p.first_move, p.pathway_text, p.route_key, p.case_study_choice, p.case_study_name, p.case_study_text,
  p.case_study_url, p.case_study_match, p.offer_expires_time, p.offer_zone, p.offer_deadline_at, p.letter_issued_on, p.letter_snapshot_json, p.fx_rates_json,
  p.price_row_id, p.price_list_name, p.price_override, p.schedule_json, p.next_seq, p.next_due_minor, COALESCE(p.next_due_allowance_minor, 0) AS next_due_allowance_minor, p.reopen_requested_at, p.reopened_at,
  COALESCE(x.second_due_pick_required, 0) AS second_due_pick_required, x.second_due_picked_at, x.second_due_picked_by, x.club_outreach_started_at, g.letter_opening,
  CASE WHEN x.second_due_six_weeks = 1 THEN 'six_weeks' WHEN x.second_due_after_video = 1 THEN 'video' ELSE 'older' END AS second_due_rule, x.video_approved_at, x.second_date_set_at, x.second_reminders_off_at,
  g.regions_json AS goal_regions_json, g.struggles_json AS goal_struggles_json, p.profile_json,
  w.commitment AS pw_commitment, w.proven_spender AS pw_proven_spender, w.window1 AS pw_window1, w.window1_level AS pw_window1_level, w.window1_why AS pw_window1_why,
  w.window2_level AS pw_window2_level, w.window2_why AS pw_window2_why, w.letter_version AS pw_letter_version,
  w.one_window_minor AS pw_one_window_minor, w.two_window_minor AS pw_two_window_minor, la.countries_tried AS la_countries_tried, la.call_answer AS la_call_answer
  FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN payment_plan_extras x ON x.submission_id = s.id LEFT JOIN player_goals g ON g.submission_id = s.id
  LEFT JOIN plan_pathway w ON w.submission_id = s.id LEFT JOIN plan_letter_answers la ON la.submission_id = s.id`;
export type { PlanRow };
export const loadPlan = (database: D1Database, submissionId: string) => database.prepare(`${PLAN_SELECT} WHERE s.id = ? AND s.flow_version = 2`).bind(submissionId).first<PlanRow>();
export const nameOf = (plan: Pick<PlanRow, "answers_json">) => { try { return applicantName(JSON.parse(plan.answers_json) as { firstName: string; lastName: string }); } catch { return ""; } };
/** Issue #174: a Custom plan's schedule, or null (a plain plan, or unreadable JSON). */
export function scheduleOf(plan: Pick<PlanRow, "schedule_json">): { amountMinor: number; dueOn: string }[] | null {
  if (!plan.schedule_json) return null;
  try { const value = JSON.parse(plan.schedule_json) as { amountMinor: number; dueOn: string }[]; return Array.isArray(value) && value.length ? value : null; } catch { return null; }
}
const letterPlan = (plan: PlanRow) => ({
  paymentOption: plan.payment_option, btPriceMinor: plan.bt_price_minor, standardPriceMinor: plan.standard_price_minor, savingMinor: plan.saving_minor,
  splitFirstMinor: plan.split_first_minor, splitSecondMinor: plan.split_second_minor, splitDueDate: plan.split_due_date, firstFundsOn: plan.first_funds_on,
  schedule: plan.paid_in_full_card === 1 ? null : scheduleOf(plan), pickRequired: plan.second_due_pick_required === 1, ...dueRule(plan),
});
/** The plan's second due date inputs (`secondDueOn`: a stored date, else the rule of the plan's letter). */
export const dueInput = (plan: Pick<PlanRow, "split_due_date" | "first_funds_on" | "second_due_pick_required" | "second_due_rule" | "video_approved_at" | "funds_received_at" | "schedule_json" | "offer_zone" | "country">) =>
  ({ splitDueDate: plan.split_due_date, firstFundsOn: plan.first_funds_on, pickRequired: plan.second_due_pick_required === 1, ...dueRule(plan) });
/** Issue #186: the player picks the second date with the first proof: a plain 2-payment Split that needs the pick, while the first proof can be sent. */
export const pickApplies = (plan: Pick<PlanRow, "payment_option" | "second_due_pick_required" | "schedule_json" | "paid_in_full_card" | "paid_in_full_at" | "split_second_minor">) =>
  plan.payment_option === "split" && plan.second_due_pick_required === 1 && !plan.schedule_json && plan.paid_in_full_card !== 1 && !plan.paid_in_full_at && (plan.split_second_minor ?? 0) > 0;
/** Issue #671: now, and the business time zone (BUSINESS_TIME_ZONE, `FlowDeps.zone`) a date-only offer ends in. */
export type BusinessClock = { zone: string; nowMs: number };
/**
 * Issue #671: the one rule for an expired offer, used by the review, the reopen request and its job: unpaid (Awaiting payment, Card requested, Card link sent), no funds in, and its
 * deadline passed (a timed offer's exact deadline, else midnight after its date in the business time zone).
 */
export const offerExpired = (plan: Pick<PlanRow, "status" | "funds_received_at" | "offer_expires_on" | "offer_deadline_at">, clock: BusinessClock) => (PAYMENT_ONLY as readonly string[]).includes(plan.status) && !plan.funds_received_at && deadlinePassed(plan, clock.zone, clock.nowMs);
/** Issue #186: the offer's day (its zone, else the business zone) at `nowMs`, for the picker bounds and the overdue flag. */
export const offerToday = (plan: Pick<PlanRow, "offer_zone">, zone: string, nowMs: number) => todayIn(plan.offer_zone ?? zone, nowMs);
/** Issue #621: the player's time zone as the plan stores it (`offer_zone`: the country's zone, which staff may have corrected on the letter setup); the country's zone only while it is empty. */
export const playerZone = (plan: Pick<PlanRow, "offer_zone" | "country">) => plan.offer_zone || countryZone(plan.country);
/** Issue #758: a plain Split's second payment runs on one clock, the player's (the approval day already is theirs). A Custom plan's instalments keep the caller's zone. */
export const secondZone = (plan: Pick<PlanRow, "offer_zone" | "country" | "payment_option" | "schedule_json">, otherwise: string) => (plan.payment_option === "split" && !scheduleOf(plan) ? playerZone(plan) : otherwise);
export const dueOf = (plan: Pick<PlanRow, "payment_option" | "bt_price_minor" | "standard_price_minor" | "saving_minor" | "split_first_minor" | "split_second_minor" | "paid_in_full_card" | "paid_in_full_at" | "schedule_json">, seq: number) => amountDueMinor({ paymentOption: plan.payment_option, btPriceMinor: plan.bt_price_minor, standardPriceMinor: plan.standard_price_minor, splitFirstMinor: plan.split_first_minor, splitSecondMinor: plan.split_second_minor, paidInFullCard: plan.paid_in_full_card === 1,
  savingMinor: plan.saving_minor, paidInFull: !!plan.paid_in_full_at, schedule: scheduleOf(plan) }, seq);
/**
 * Issue #344, QA F1: the agreed amount of the first payment, which Adjust amount due may move by the tolerance in total, however many adjustments are made. It is the first
 * payment of the latest plan version not made by Adjust amount due (version 1, or a Change plan version, which had its own approval); with no versions yet, the plan as it stands.
 */
export async function agreedFirstDue(database: D1Database, plan: PlanRow): Promise<number> {
  const row = await database.prepare(`SELECT v.values_json FROM plan_versions v WHERE v.submission_id = ? AND NOT EXISTS (SELECT 1 FROM plan_events e WHERE e.submission_id = v.submission_id
      AND e.kind = 'amount_due_adjusted' AND json_extract(e.detail_json, '$.version') = v.version) ORDER BY v.version DESC LIMIT 1`).bind(plan.submission_id).first<{ values_json: string }>();
  if (!row) return dueOf(plan, 1);
  const values = JSON.parse(row.values_json) as { paymentOption: string; btPriceMinor: number; standardPriceMinor: number; savingMinor: number; splitFirstMinor: number | null; splitSecondMinor: number | null;
    schedule: { amountMinor: number; dueOn: string }[] | null };
  return dueOf({ ...plan, payment_option: values.paymentOption, bt_price_minor: values.btPriceMinor, standard_price_minor: values.standardPriceMinor, saving_minor: values.savingMinor,
    split_first_minor: values.splitFirstMinor, split_second_minor: values.splitSecondMinor, schedule_json: values.schedule ? JSON.stringify(values.schedule) : null }, 1);
}
/**
 * SQL for the later instalment now payable (issue #174): its seq and its amount, on a `payment_plans` row aliased `alias`. A plain split is always seq 2 at split_second_minor; a
 * Custom plan moves on to the next instalment once one is recorded in full, so only one later instalment is payable (and reminded) at a time, in order.
 */
export const nextSeqSql = (alias: string) => `${alias}.next_seq`;
/**
 * The amount that counts as paying the instalment now payable, in SQL: its amount less the allowance (issue #344: set when it was accepted within the tolerance or overridden), so
 * every check of "recorded in full" (reminders, flags, the advance, emails) treats an accepted instalment as paid.
 */
export const nextDueSql = (alias: string) => `(COALESCE(${alias}.next_due_minor, ${alias}.split_second_minor) - COALESCE(${alias}.next_due_allowance_minor, 0))`;
/** The instalment now payable's amount, with no allowance (what is shown and asked for). */
export const nextAmountSql = (alias: string) => `COALESCE(${alias}.next_due_minor, ${alias}.split_second_minor)`;
/**
 * Issue #176, decision Q4: the currency a payment is received in, by default: the currency the payer was told to transfer, i.e. the local currency fixed with its rate when the
 * instructions first showed, else euros (the settlement currency alone has no rate, and the screen then shows euros only). A card payment is the euro standard price through
 * Shopify. The reviewer can choose another currency and enter the amount when the money arrived otherwise. Issue #180: an offer with locked rates (no fx_currency) defaults to its
 * offer currency (the settlement currency when it can be paid, else EUR).
 */
export const paymentCurrencyOf = (plan: Pick<PlanRow, "fx_currency" | "fx_rates_json" | "settlement_currency">, method: string, banks: Partial<Record<BankCurrency, unknown>> = {}) =>
  method === "card" ? "EUR" : plan.fx_currency ?? (plan.fx_rates_json ? offerCurrencyOf(plan.settlement_currency, banks, lockedRatesOf(plan)) : "EUR");
export const payerIsSeparate = (plan: Pick<PlanRow, "payer_email" | "player_email">) => plan.payer_email.trim().toLowerCase() !== plan.player_email.trim().toLowerCase();

/* ---------- Activation: letter, account, set-password link (items 3, 4, 24) ---------- */

/** A claimed send key older than this, never completed, is taken as abandoned (a crash, a lost worker) and may be claimed again. */
export const SEND_LEASE_MS = 10 * 60_000;
/**
 * One-time send steps (review round 3, items 1 and 3), keyed `<prefix>:<step>:<submission>` in `scheduled_sends`. A step is CLAIMED when its key goes in (or an abandoned key
 * older than the lease is taken over) and COMPLETED only when its work succeeded (`completed_at`); a failed step deletes its own key so a retry runs it. A key another call holds
 * and has not completed is NOT done: `complete` turns false and the caller leaves the plan open for a retry. `allDoneSql` checks, in the caller's final statement, that every
 * expected key is completed.
 */
export function sendSteps(database: D1Database, prefix: string, submissionId: string, nowMs: number) {
  // The claim token: the time (for the lease) and a nonce, so only this call completes or releases its own claim.
  const at = `${iso(nowMs)}#${crypto.randomUUID()}`, lease = iso(nowMs - SEND_LEASE_MS), keys: string[] = [];
  // Review round 7, item 4: which failures this call saw. `noContactOnly` is true only when every failed step was a WhatsApp request that found no GHL contact.
  // Issue #307: `packWait` counts the steps that waited for an unreadable Welcome Pack (before the 60 minutes are over); `packWaitOnly` is true when those were the only failures.
  // Issue #155: `pending` is a WhatsApp step waiting for its email (open, not a failure); `whatsappOnly` is true when every failed step was a WhatsApp step.
  const state = { complete: true, failed: 0, noContact: 0, held: 0, packWait: 0, whatsappFailed: 0 };
  const run = async (step: string, work: () => Promise<StepOutcome>) => {
    const key = `${prefix}:${step}:${submissionId}`;
    keys.push(key);
    const claimed = (await database.prepare(`INSERT INTO scheduled_sends(key, sent_at) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET sent_at = excluded.sent_at WHERE scheduled_sends.completed_at IS NULL AND scheduled_sends.sent_at <= ?`).bind(key, at, lease).run()).meta.changes === 1;
    if (!claimed) {
      if (!(await database.prepare("SELECT 1 FROM scheduled_sends WHERE key = ? AND completed_at IS NOT NULL").bind(key).first())) { state.complete = false; state.held++; }
      return;
    }
    let outcome: StepOutcome = false;
    try { outcome = await work(); } catch { outcome = false; }
    const ok = outcome === true;
    if (!ok && outcome !== "pending") { state.failed++; if (outcome === "no_contact") state.noContact++; if (outcome === "pack_wait") state.packWait++; if (WHATSAPP_STEPS.has(step)) state.whatsappFailed++; }
    if (ok) await database.prepare("UPDATE scheduled_sends SET completed_at = ? WHERE key = ? AND sent_at = ?").bind(iso(nowMs), key, at).run();
    else {
      state.complete = false;
      await database.prepare("DELETE FROM scheduled_sends WHERE key = ? AND completed_at IS NULL AND sent_at = ?").bind(key, at).run().then(() => undefined, () => log("payment_send_release_failed"));
    }
  };
  /** SQL true only when every step run so far is completed. No binds (the keys are inlined as quoted literals). */
  const allDoneSql = () => `(SELECT COUNT(*) FROM scheduled_sends WHERE completed_at IS NOT NULL AND key IN (${keys.map(key => `'${key.replaceAll("'", "''")}'`).join(",")})) = ${keys.length}`;
  return { run, allDoneSql, get complete() { return state.complete; }, get noContactOnly() { return state.failed > 0 && state.failed === state.noContact && state.held === 0; },
    get packWaitOnly() { return state.failed > 0 && state.failed === state.packWait && state.held === 0; },
    get whatsappOnly() { return state.failed > 0 && state.failed === state.whatsappFailed && state.held === 0; } };
}
/** What a send step's work answers: done, failed, failed for no GHL contact, waiting for the Welcome Pack, or (issue #155) a WhatsApp waiting for its email. */
type StepOutcome = boolean | "no_contact" | "pack_wait" | "pending";
/** Issue #155: the WhatsApp steps of setup and the welcome. When only these are open at the retry bound they are given up (`whatsapp_given_up`) and the operation completes. */
const WHATSAPP_STEPS = new Set(["whatsapp_set_password", "whatsapp_letter", "whatsapp"]);
/** Issue #155: how the retry job ends WhatsApp-only failures: the attempt limit, or 24 hours without a GHL contact. */
export type WhatsappGiveUp = "retries_exhausted" | "no_contact";
/** The new-flow statuses, as SQL. */
export const FLOW_STATUSES_SQL = `(${PLAN_STATUSES.map(status => `'${status}'`).join(", ")})`;
/**
 * What may be activated: unactivated, not declined, a custom split approved, in any new-flow status. Review round 4, item 2: not only Awaiting payment, so a setup delivery left
 * unfinished (the invite went out, the letter failed) is still finished after the player uploads a proof or requests a card. Completed steps are never sent again (their keys).
 */
const ACTIVATABLE = `activated_at IS NULL AND split_declined_at IS NULL AND (split_custom = 0 OR split_approved_at IS NOT NULL)
  AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = payment_plans.submission_id AND flow_version = 2 AND status IN ${FLOW_STATUSES_SQL})`;
/**
 * Issue #152 (Offer expiry, held letter): the plan expired (effective deadline) while the player letter step is still pending. One condition for the activation job's query and its
 * attempt count, so a held plan neither fills the batch nor uses a retry. Binds: now (ISO), today in the business zone (YYYY-MM-DD). `p` is the payment_plans alias.
 */
export const HELD_LETTER_SQL = `((p.offer_deadline_at IS NOT NULL AND p.offer_deadline_at <= ?) OR (p.offer_deadline_at IS NULL AND p.offer_expires_on < ?))
  AND NOT EXISTS (SELECT 1 FROM scheduled_sends ss WHERE ss.key = 'activation:letter:' || p.submission_id AND ss.completed_at IS NOT NULL)`;
/**
 * Review round 4, item 3: a WhatsApp request that failed or found no contact is a failed step (retried); the staging or read-only stub is done on purpose. Round 7, item 4: a
 * no-contact failure is told apart (only that one gives back the job's attempt). Issue #155: a cancelled request (a pre-send check failed, `whatsapp_skipped`) is done and never
 * retried; a pending one (its email is still open) stays open without counting as a failure.
 */
const whatsappStep = (result: WhatsappResult): StepOutcome => result === "no_contact" ? "no_contact" : result === "pending" ? "pending" : result === "requested" || result === "stubbed" || result === "cancelled";

/**
 * Sends what setup promises, once: the player account (created or linked), the set-password link, the Acceptance Letter PDF by email (player, copy to a separate payer) and the
 * WhatsApp copies. A non-default split waits for a funds reviewer's approval. Never throws.
 *
 * Recoverable (review round 2, item 1; round 3, item 1): each send is a step (`activation:<step>:<submission>`, `sendSteps`): claimed once, completed only after it succeeded,
 * released when it failed. A step another call still holds is not done. `activated_at` is written by one conditional statement that checks every expected step is completed,
 * so a concurrent call never marks the plan activated while a send is unfinished; the retry job finishes it (an abandoned claim is taken over after the lease).
 * "failed_no_contact" (round 7, item 4): the only failed steps were WhatsApp requests that found no GHL contact; any mail failure answers "failed".
 * "blocked": a permanent failure (the player's email belongs to a non-player account); retrying does not help.
 */
export async function activatePlan(deps: FlowDeps, submissionId: string, options: { giveUpWhatsapp?: WhatsappGiveUp } = {}): Promise<"activated" | "waiting" | "done" | "failed" | "failed_no_contact" | "failed_whatsapp" | "blocked"> {
  try {
    const nowMs = (deps.now ?? Date.now)(), at = iso(nowMs), database = deps.database;
    const eligible = await database.prepare(`SELECT activated_at FROM payment_plans WHERE submission_id = ? AND ${ACTIVATABLE}`).bind(submissionId).first();
    if (!eligible) {
      const plan = await loadPlan(database, submissionId);
      return plan?.activated_at ? "done" : "waiting";
    }
    const plan = await loadPlan(database, submissionId);
    if (!plan) return "failed";
    const playerName = nameOf(plan);
    const steps = sendSteps(database, "activation", submissionId, nowMs), once = steps.run;
    // The account first, so the letter's next steps are true when it arrives. Idempotent: a retry finds and links the same account.
    const account = await ensurePlayerAccount(deps, plan, playerName);
    if (!account) return "blocked";
    // Phase 3: the player's contact, so Steps 1 to 5 work from Proof uploaded (portal-only outside live GHL). A live GHL failure is retried by the scheduled job.
    await linkFlowContact(deps, submissionId);
    await once("account", async () => { await eventStatement(database, { submissionId, kind: "account_created", at, detail: { existing: account.existing }, newId: deps.newId }).run(); return true; });
    const input = { ...letterPlan(plan), playerName, package: plan.package, windows: plan.windows, offerExpiresOn: plan.offer_expires_on, reference: plan.reference, baseUrl: deps.baseUrl, ...(await letterAmounts(database, plan)) };
    // Review round 6, item 6: once Funds received is ticked the letter ("offer open until..., pay now") is never sent; its steps complete as skipped, with an evidence note.
    const paidSkip = async (step: string) => {
      const row = await database.prepare("SELECT funds_received_at FROM payment_plans WHERE submission_id = ?").bind(submissionId).first<{ funds_received_at: string | null }>();
      if (!row?.funds_received_at) return false;
      await record(deps, submissionId, "letter_skipped", { step, reason: "funds_received" });
      return true;
    };
    const inviteDeps = inviteDepsOf(deps);
    // The standard set-password email (30-day link, stored on the plan): only where no letter can carry the login (a letter skipped after Funds received) and for a WhatsApp renewal.
    let issued: string | null = null;
    const invite = () => issueInvitation(inviteDeps, { id: account.id, email: account.email, name: account.name }, { withPdf: false, intro: SETUP_INVITE_INTRO, newFlow: true, onLink: async (href, id) => { issued = id; await storeInviteLink(database, submissionId, href, id); } });
    // Issue #155, item 2: at the retry bound with only WhatsApp steps open, the job runs setup once more with `giveUpWhatsapp`: each open WhatsApp step closes as given up.
    const givenUp = async (template: WhatsappTemplate) => {
      if (!options.giveUpWhatsapp) return false;
      await record(deps, submissionId, "whatsapp_given_up", { template, reason: options.giveUpWhatsapp });
      return true;
    };
    const inviteDone = (result: Awaited<ReturnType<typeof invite>>) => deps.environment === "production" ? result === "sent" : result !== "failed";
    /*
     * Plan 0109, Gap 1 (J2): ONE setup email to the player, the Acceptance Letter PDF and a "Set your password" button. The link comes from `getOrMintInvitation` under the account's
     * invitation lock: the plan's open link is re-used, so a retry after a failed send carries the same (current, valid) link, and a failed send never revokes it. A letter that was
     * sent is never sent again (its step key). `invite_sent_at` is stamped when the letter with the login succeeds (reminders start then).
     */
    await once("letter", async () => {
      if (await paidSkip("letter")) {
        if (account.status === "active") return true;
        const outcome = await withInviteLock(database, account.id, nowMs, async () => {
          const result = await invite();
          if (result === "sent") await database.prepare("UPDATE payment_plans SET invite_sent_at = ? WHERE submission_id = ?").bind(at, submissionId).run();
          return inviteDone(result);
        });
        return outcome === "held" ? false : outcome;
      }
      // Issue #152 (held letter): an expired offer gets no letter until it is extended; the send claim rechecks the effective deadline.
      const live = (await loadPlan(database, submissionId)) ?? plan;
      if (deadlinePassed(live, deps.zone, nowMs)) { await record(deps, submissionId, "letter_held", { reason: "offer_expired" }); return false; }
      // Issue #359: a missing or broken amount never goes out as "€NaN": the letter is held, the retries stop and the funds reviewers are alerted (Retry setup emails sends it).
      const missing = letterPriceProblem(letterPlan(live));
      if (missing) { await letterPriceHeld(deps, live, missing, at); return false; }
      // Issue #152: the snapshot is saved before the first delivery attempt and refreshed on a retry (an extension changes the deadline); it freezes once this step completes.
      const snapshot = await letterSnapshot(deps, live, nowMs);
      const file = await letterAttachment(deps, submissionId, snapshot, input, "player");
      if (!file) return false;
      const send = async (login?: { href: string; id: string }) => {
        const setPasswordUrl = login?.href;
        const result = await sendLoggedResult(deps, submissionId, "player", { ...letterMail({ ...input, ...mailWords(snapshot), to: plan.player_email, copy: false, setPasswordUrl, firstName: String(firstNameOf(plan) ?? "") }), attachments: [file], ...letterSender(deps) }, "acceptance_letter");
        if (result === "sent") await database.prepare(`UPDATE payment_plans SET letter_sent_at = ?${setPasswordUrl ? ", invite_sent_at = ?" : ""} WHERE submission_id = ?`).bind(...(setPasswordUrl ? [at, at] : [at]), submissionId).run();
        // Issue #155, item 3: the invitation the letter carried (its email went), as an internal record the setup WhatsApp checks against.
        if (result === "sent" && login) {
          await database.prepare("UPDATE invitations SET sent_at = COALESCE(sent_at, CURRENT_TIMESTAMP) WHERE id = ?").bind(login.id).run().catch(() => log("payment_invite_sent_failed"));
          await record(deps, submissionId, LETTER_INVITE, { invitationId: login.id });
        }
        if (result !== "failed") await record(deps, submissionId, "letter_generated", { sent: result === "sent", login: !!setPasswordUrl });
        return result !== "failed";
      };
      if (account.status === "active") return send();
      // Another writer (a resend) holds the lock: retried later.
      const outcome = await withInviteLock(database, account.id, nowMs, async () => send(await getOrMintInvitation(inviteDeps, account.id, submissionId)));
      return outcome === "held" ? false : outcome;
    });
    if (account.status !== "active") {
      // Plan 0108 (owner decision 19 Nov 2026, criterion 3), unchanged by plan 0109: the WhatsApp copy carries the same set-password link as the email (the letter now). The live link
      // is stored on the plan (`invite_link`), so a WhatsApp retry re-uses it. Every invitation writer and the set-password WhatsApp request hold the account's invitation lock.
      await once("whatsapp_set_password", async () => await givenUp("set_password")
        || setupWhatsapp(deps, submissionId, account, { name: playerName, portalUrl: new URL("/login", deps.baseUrl).href }, async () => { issued = null; return { result: await invite(), id: issued }; }, nowMs));
    }
    // Plan 0109, Gap 5 (J7): a guardian-filled registration gives the parent their own account and their own letter email with their own link (never the player's account).
    const guardian = guardianOf(plan.answers_json);
    // Issue #152 (Letter snapshot, Order): the copies wait until the player letter succeeded, then render from its frozen snapshot.
    if (guardian) await once("parent_letter", async () => await playerLetterDone(database, submissionId) && (await setupParent(deps, submissionId)).done);
    if (payerIsSeparate(plan)) await once("letter_copy", async () => {
      if (await paidSkip("letter_copy")) return true;
      if (!(await playerLetterDone(database, submissionId))) return false;
      // The payer is the parent: one email to that address (the parent's letter), once the parent step is done; a parent who got no letter (refused, active, invited) gets the copy.
      if (guardian && guardian.email === plan.payer_email.trim().toLowerCase()) {
        if (!(await database.prepare("SELECT 1 FROM scheduled_sends WHERE key = ? AND completed_at IS NOT NULL").bind(`activation:parent_letter:${submissionId}`).first())) return false;
        if ((await database.prepare("SELECT parent_invite_sent_at FROM payment_plans WHERE submission_id = ?").bind(submissionId).first<{ parent_invite_sent_at: string | null }>())?.parent_invite_sent_at) {
          await record(deps, submissionId, "letter_skipped", { step: "letter_copy", reason: "parent_letter" });
          return true;
        }
      }
      const snapshot = await letterSnapshot(deps, (await loadPlan(database, submissionId)) ?? plan, nowMs), file = await letterAttachment(deps, submissionId, snapshot, input, "copy");
      if (!file) return false;
      return await sendLoggedResult(deps, submissionId, "payer", { ...letterMail({ ...input, ...mailWords(snapshot), to: plan.payer_email, copy: true }), attachments: [file], ...letterSender(deps) }, "acceptance_letter_copy") !== "failed";
    });
    // To confirm item 24: the WhatsApp copy of the letter (the main lines; the PDF stays in the email). Issue #155, item 7: it waits for the player letter and sends its frozen snapshot.
    await once("whatsapp_letter", async () => {
      if (await givenUp("acceptance_letter") || await paidSkip("whatsapp_letter")) return true;
      if (!(await playerLetterDone(database, submissionId))) return "pending";
      return whatsappStep(await letterCopyWhatsapp(deps, submissionId, playerName));
    });
    // A failed step (released) or one another call still holds leaves activation open for the retry.
    if (!steps.complete) return steps.noContactOnly ? "failed_no_contact" : steps.whatsappOnly ? "failed_whatsapp" : "failed";
    // Round 3, item 1: the stamp itself verifies every expected step is completed.
    const done = await database.prepare(`UPDATE payment_plans SET activated_at = ?, updated_at = ? WHERE submission_id = ? AND ${ACTIVATABLE} AND ${steps.allDoneSql()}`).bind(at, at, submissionId).run();
    if (done.meta.changes === 1) return "activated";
    return (await loadPlan(database, submissionId))?.activated_at ? "done" : "failed";
  } catch { log("payment_activation_failed"); return "failed"; }
}

/**
 * Issue #359: the letter email's amounts in the agreed currency, the same as the payment screen's first bank block: the offer currency (`offerCurrencyOf`) at the plan's locked rate
 * or fixed price; euros when the plan pays in EUR or has no quote for that currency.
 */
export async function letterAmounts(database: D1Database, plan: PlanRow): Promise<{ money: (eurMinor: number) => string; moneyTotal: (eurMinors: readonly number[]) => string }> {
  const banks = (await readPaymentSettings(database)).banks, rates = lockedRatesOf(plan), fixed = fixedQuotesOf(plan), currency = offerCurrencyOf(plan.settlement_currency, banks, rates);
  return {
    money: minor => {
      const local = currency === "EUR" ? undefined : quoteMinor(minor, currency, rates, fixed);
      return local === undefined ? euro(minor) : moneyMinor(local, currency);
    },
    // The total is the payments' own quotes added (the same sum as the letter PDF's "You pay"), never the euro total converted in one step.
    moneyTotal: minors => {
      const local = currency === "EUR" ? undefined : quoteTotalMinor(minors, currency, rates, fixed);
      return local === undefined ? euro(minors.reduce((sum, minor) => sum + minor, 0)) : moneyMinor(local, currency);
    },
  };
}
export const letterMoney = async (database: D1Database, plan: PlanRow) => (await letterAmounts(database, plan)).money;
/**
 * Issue #449 (R2 §5.2): the old and the new total when plan version `version` (else the newest) moved the plan from paying in full to a split, read from that version and the one
 * before it in `plan_versions` (no price is worked out again), in the agreed currency (`letterMoney`). Null for any other change, with no versions, or on a read error.
 */
export async function fullToSplitChange(database: D1Database, plan: PlanRow, version?: number): Promise<{ before: string; now: string } | null> {
  try {
    const { results } = await database.prepare("SELECT version, values_json FROM plan_versions WHERE submission_id = ? AND version <= ? ORDER BY version DESC LIMIT 2")
      .bind(plan.submission_id, version ?? Number.MAX_SAFE_INTEGER).all<{ version: number; values_json: string }>();
    const [after, before] = results;
    if (!after || !before || before.version !== after.version - 1 || (version !== undefined && after.version !== version)) return null;
    const parse = (json: string) => { try { return JSON.parse(json) as VersionTotal; } catch { return null; } };
    const from = parse(before.values_json), to = parse(after.values_json);
    if (!fullToSplitTotals(from, to)) return null;
    return fullToSplitTotals(from, to, await letterMoney(database, plan));
  } catch { log("full_to_split_totals_failed"); return null; }
}
/**
 * Issue #359: the letter is held because an amount is missing. One conditional batch stops the activation retries (`activation_failed_at`, as a give-up does) and logs
 * `letter_held` with what is missing; only the call that made the stamp alerts the funds reviewers (else the Player Approvers) and the closer, in the app. "Retry setup emails" on
 * the registration runs the setup again, which sends the letter once the amount is set. Never throws.
 */
async function letterPriceHeld(deps: FlowDeps, plan: PlanRow, missing: LetterPriceProblem, at: string) {
  try {
    const database = deps.database, id = plan.submission_id;
    const results = await database.batch([
      database.prepare("UPDATE payment_plans SET activation_failed_at = ? WHERE submission_id = ? AND activated_at IS NULL AND activation_failed_at IS NULL").bind(at, id),
      database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'letter_held',NULL,? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND activation_failed_at = ?)")
        .bind(crypto.randomUUID(), id, at, JSON.stringify({ reason: "price_missing", missing }), id, at),
    ]);
    if (results[0].meta.changes !== 1) return;
    let { results: staff } = await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1").all<{ id: string }>();
    if (!staff.length) staff = (await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active' AND is_player_approver = 1").all<{ id: string }>()).results;
    const ids = [...new Set([...(plan.submitted_by_user_id ? [plan.submitted_by_user_id] : []), ...staff.map(row => row.id)])], name = nameOf(plan) || "A player";
    if (!ids.length) { log("letter_price_alert_no_recipient"); return; }
    await database.batch(ids.map(accountId => database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), accountId, "letter_price_missing", `Letter not sent for ${name}: price missing`, letterPriceAlert(missing), `/approvals/${id}`, at)));
  } catch { log("letter_price_held_failed"); }
}
/** Issue #359: the alert's words, on the notification and on the registration. */
export const letterPriceAlert = (missing: LetterPriceProblem) =>
  `The Acceptance Letter was not sent because ${LETTER_PRICE_PROBLEM_TEXT[missing]} is missing. Set it with Change plan, then use Retry setup emails. The letter goes out once.`;

/* ---------- Setup and letter-copy WhatsApp (issue #155) ---------- */

/** Issue #155: the internal evidence rows of the setup WhatsApp (lib/internal-events.ts): never in the review payload, the evidence export or the activity log. */
const LETTER_INVITE = "letter_invite", SETUP_RENEWAL = "setup_renewal";

/**
 * The invitations the setup WhatsApp may carry: the letter's and the renewals setup recorded. A letter sent before issue #155 has no record: its stored invitation counts while no
 * deliberate resend happened (a resend owns the WhatsApp of its own link).
 */
async function setupLinkIds(database: D1Database, submissionId: string, current: string): Promise<boolean> {
  const { results } = await database.prepare("SELECT kind, detail_json FROM plan_events WHERE submission_id = ? AND kind IN (?, ?)").bind(submissionId, LETTER_INVITE, SETUP_RENEWAL).all<{ kind: string; detail_json: string }>();
  const ids = new Set<string>();
  for (const row of results) { try { const id = (JSON.parse(row.detail_json) as { invitationId?: unknown }).invitationId; if (typeof id === "string") ids.add(id); } catch { /* ignored */ } }
  if (ids.has(current)) return true;
  if (results.some(row => row.kind === LETTER_INVITE)) return false;
  return !(await database.prepare("SELECT 1 FROM plan_events WHERE submission_id = ? AND kind = 'invite_resent'").bind(submissionId).first());
}

/** Issue #155: the marker that setup tried to renew this stale invitation (so a link its failed renewal revoked is renewed again, not taken for a resend). */
const renewalTried = (submissionId: string, stale: string) => `activation:renewal_tried:${submissionId}:${stale}`;
type SetupVerdict = { skip: string } | { wait: string } | { renew: string } | { send: { id: string; link: string } };
/**
 * Issue #155, Pre-send check `set_password` (setup), read now: the letter was sent; the stored invitation is the letter's or a recorded setup renewal, not revoked or accepted; the
 * player can still log in (`isLoginEligible`). An expired one is renewed (by email) before any WhatsApp.
 */
async function setupVerdict(deps: FlowDeps, submissionId: string, accountId: string, nowMs: number): Promise<SetupVerdict> {
  const database = deps.database;
  if (!(await database.prepare("SELECT letter_sent_at FROM payment_plans WHERE submission_id = ?").bind(submissionId).first<{ letter_sent_at: string | null }>())?.letter_sent_at) return { skip: "no_email" };
  const current = await setupInvite(database, submissionId, accountId, nowMs);
  if (current.state === "accepted") return { skip: "password_set" };
  if (current.state === "none") return { skip: "no_link" };
  if (!(await setupLinkIds(database, submissionId, current.id))) return { skip: "link_changed" };
  // Revoked by setup's own renewal whose email failed (minting revokes the older link before the send): renewed again. Revoked by anything else: a resend owns it.
  if (current.state === "revoked" && !(await database.prepare("SELECT 1 FROM scheduled_sends WHERE key = ?").bind(renewalTried(submissionId, current.id)).first())) return { skip: "link_changed" };
  const account = await database.prepare("SELECT id, role, status FROM account WHERE id = ?").bind(accountId).first<{ id: string; role: string; status: string }>();
  if (!account || (await isLoginEligible(database, account)).kind !== "eligible") return { skip: "ineligible" };
  if (current.state !== "live") return { renew: current.id };
  return { send: { id: current.id, link: current.link } };
}

/**
 * Issue #155, item 3 (J3): the setup `set_password` WhatsApp, after the letter step. It never mints from `getOrMintInvitation` and never revokes: it reads the stored invitation.
 * No live GHL: the readiness is recorded (stubbed, no contact or failed) without a link and without reading one. Live: under the account's invitation lock, the stored link is
 * sent when it passes `setupVerdict`, checked again right before the tag add. A resend that replaced the link closes it (`link_changed`, never renewed). An expired link is renewed
 * once per stale invitation with the standard set-password email (`activation:renewal_email:<submission>:<stale>`), recorded as `setup_renewal`, then sent.
 */
async function setupWhatsapp(deps: FlowDeps, submissionId: string, account: { id: string }, values: Record<string, string>,
  renew: () => Promise<{ result: Awaited<ReturnType<typeof issueInvitation>>; id: string | null }>, nowMs: number): Promise<StepOutcome> {
  const database = deps.database, now = () => (deps.now ?? Date.now)();
  // Round 12: never while the email step (the letter, plan 0109) is unfinished or held by another call.
  if (!(await playerLetterDone(database, submissionId))) return "pending";
  const first = await setupVerdict(deps, submissionId, account.id, now());
  if ("skip" in first && first.skip === "no_email") { await skipWhatsapp(deps, submissionId, "set_password", "no_email"); return true; }
  const readiness = await whatsappReadiness(deps, submissionId);
  // Issue #355: the number is on another GHL contact: no WhatsApp, closed for good with the reason; the email carries the link.
  if (readiness === "phone_elsewhere") { await skipWhatsapp(deps, submissionId, "set_password", PHONE_ON_OTHER_CONTACT); return true; }
  if (readiness !== "live") {
    await noteWhatsapp(deps, submissionId, "set_password", readiness === "stub" ? "stubbed" : readiness);
    return readiness === "stub" ? true : readiness === "no_contact" ? "no_contact" : false;
  }
  const outcome = await withInviteLock(database, account.id, nowMs, async (): Promise<StepOutcome> => {
    let verdict = await setupVerdict(deps, submissionId, account.id, now());
    if ("renew" in verdict) {
      const stale = verdict.renew, key = `activation:renewal_email:${submissionId}:${stale}`, at = iso(now());
      if ((await database.prepare("INSERT INTO scheduled_sends(key, sent_at) VALUES (?, ?) ON CONFLICT(key) DO NOTHING").bind(key, at).run()).meta.changes !== 1) return false;
      await database.prepare("INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING").bind(renewalTried(submissionId, stale), at, at).run();
      const renewal = await renew();
      if (renewal.result !== "sent" && renewal.result !== "not_sent") {
        await database.prepare("DELETE FROM scheduled_sends WHERE key = ?").bind(key).run().catch(() => undefined);
        // Production: the mailer failed, retried. Elsewhere the guard refused the address on purpose: closed, as its email was.
        if (deps.environment === "production") return false;
        await skipWhatsapp(deps, submissionId, "set_password", "no_email");
        return true;
      }
      await database.prepare("UPDATE scheduled_sends SET completed_at = ? WHERE key = ?").bind(at, key).run();
      if (renewal.id) await record(deps, submissionId, SETUP_RENEWAL, { invitationId: renewal.id, replaced: stale });
      verdict = await setupVerdict(deps, submissionId, account.id, now());
    }
    if ("skip" in verdict) { await skipWhatsapp(deps, submissionId, "set_password", verdict.skip); return true; }
    if ("wait" in verdict || "renew" in verdict) return "pending";
    const chosen = verdict.send;
    return whatsappStep(await requestWhatsapp(deps, submissionId, "set_password", { ...values, setPasswordUrl: chosen.link }, { check: async (): Promise<WhatsappCheck> => {
      const again = await setupVerdict(deps, submissionId, account.id, now());
      if ("send" in again) return again.send.id === chosen.id && again.send.link === chosen.link ? SEND : { skip: "link_changed" };
      // Expired during the check: no WhatsApp, the step stays open and the next run renews it.
      return "renew" in again ? { wait: "expired" } : again;
    } }));
  });
  return outcome === "held" ? false : outcome;
}

/**
 * Issue #155, item 7, Pre-send check `acceptance_letter`: the player letter was sent and its snapshot is frozen; read fresh before each GHL write: Funds received not ticked, the
 * offer not expired, and the effective deadline and the payment terms (price line, card switch) still the snapshot's. The payload is the snapshot, the deadline in the player's wording ("{time} your time"): this message goes to the player, not to a parent or payer.
 */
async function letterCopyWhatsapp(deps: FlowDeps, submissionId: string, name: string): Promise<WhatsappResult> {
  const plan = await loadPlan(deps.database, submissionId);
  if (!plan) return "failed";
  const skip = async (reason: string) => { await skipWhatsapp(deps, submissionId, "acceptance_letter", reason); return "cancelled" as const; };
  if (!plan.letter_sent_at) return skip("no_email");
  let snapshot: LetterSnapshot | null = null;
  try { snapshot = plan.letter_snapshot_json ? JSON.parse(plan.letter_snapshot_json) as LetterSnapshot : null; } catch { snapshot = null; }
  if (!snapshot?.deadlineAt || !snapshot.priceLine) return skip("no_snapshot");
  const frozen = snapshot;
  return requestWhatsapp(deps, submissionId, "acceptance_letter", { name, program: packageLabel(plan.package), windows: plan.windows, price: frozen.priceLine, offerOpenUntil: frozen.heldUntil, reference: plan.reference }, { check: async () => {
    const live = await loadPlan(deps.database, submissionId);
    if (!live) return { skip: "no_snapshot" };
    if (live.funds_received_at) return { skip: "funds_received" };
    if (deadlinePassed(live, deps.zone, (deps.now ?? Date.now)())) return { skip: "expired" };
    if (effectiveDeadlineMs(live, deps.zone) !== Date.parse(frozen.deadlineAt) || live.paid_in_full_card === 1 || priceLine(letterPlan(live)) !== frozen.priceLine) return { skip: "terms_changed" };
    return SEND;
  } });
}

/* ---------- Letter snapshot (issue #152) ---------- */

const letterKey = (submissionId: string) => `activation:letter:${submissionId}`;
/** The player letter step is completed (sent, or skipped after Funds received). */
export const playerLetterDone = async (database: D1Database, submissionId: string) =>
  !!(await database.prepare("SELECT 1 FROM scheduled_sends WHERE key = ? AND completed_at IS NOT NULL").bind(letterKey(submissionId)).first());
const firstNameOf = (plan: Pick<PlanRow, "answers_json">) => { try { return (JSON.parse(plan.answers_json) as { firstName?: unknown }).firstName; } catch { return undefined; } };
/**
 * The letter snapshot (Letter snapshot): while the player letter is unsent it is rebuilt from the live plan and saved (so a retry after an extension carries the new deadline), keeping
 * the issue date of the first attempt; once the player letter step is completed it is frozen and every copy and retry reads it. A legacy plan sent before #152 (no snapshot) gets one
 * built with the issue date of `letter_sent_at`, not saved.
 */
export async function letterSnapshot(deps: FlowDeps, plan: PlanRow, nowMs: number): Promise<LetterSnapshot> {
  const database = deps.database, id = plan.submission_id, sent = await playerLetterDone(database, id);
  if (plan.letter_snapshot_json && sent) return JSON.parse(plan.letter_snapshot_json) as LetterSnapshot;
  // Issue #257: until the letter is sent, the lock takes the fixed prices in force now (the Airwallex rates taken with the offer stay); it freezes with the snapshot.
  if (!sent) plan = await refreshFixedLock(database, plan);
  const issuedOn = plan.letter_issued_on ?? todayIn(deps.zone, plan.letter_sent_at ? Date.parse(plan.letter_sent_at) : nowMs);
  // Issue #225: the title block, player table and sections 7 and 8 (a letter number for a personalised plan; a legacy plan keeps the plain letter).
  const letter = personalised(plan) ? await letterSources(deps, plan, issuedOn, nowMs) : undefined;
  const snapshot = buildSnapshot(plan, { firstName: firstNameOf(plan), issuedOn, businessZone: deps.zone, priceLine: priceLine(letterPlan(plan)), baseUrl: deps.baseUrl, ...(await snapshotSources(database, plan)), ...(letter ? { letter } : {}) });
  if (sent) return snapshot;
  await database.prepare(`UPDATE payment_plans SET letter_issued_on = COALESCE(letter_issued_on, ?), letter_snapshot_json = ? WHERE submission_id = ?
    AND NOT EXISTS (SELECT 1 FROM scheduled_sends WHERE key = ? AND completed_at IS NOT NULL)`).bind(issuedOn, JSON.stringify(snapshot), id, letterKey(id)).run();
  const stored = await database.prepare("SELECT letter_snapshot_json FROM payment_plans WHERE submission_id = ?").bind(id).first<{ letter_snapshot_json: string | null }>();
  return stored?.letter_snapshot_json ? JSON.parse(stored.letter_snapshot_json) as LetterSnapshot : snapshot;
}
/** Issue #257: the plan with its lock re-read against the fixed-price settings now, saved only while the letter is not sent. A legacy plan with no lock is left as it is. */
async function refreshFixedLock(database: D1Database, plan: PlanRow): Promise<PlanRow> {
  if (!plan.fx_rates_json) return plan;
  let lock: LockedRates;
  try { lock = JSON.parse(plan.fx_rates_json) as LockedRates; } catch { return plan; }
  if (!lock || typeof lock !== "object" || !lock.perEur) return plan;
  const next = JSON.stringify(await lockWithFixedPrices(database, lock, plan));
  if (next === plan.fx_rates_json) return plan;
  await database.prepare(`UPDATE payment_plans SET fx_rates_json = ? WHERE submission_id = ? AND fx_rates_json = ? AND NOT EXISTS (SELECT 1 FROM scheduled_sends WHERE key = ? AND completed_at IS NOT NULL)`)
    .bind(next, plan.submission_id, plan.fx_rates_json, letterKey(plan.submission_id)).run();
  return (await loadPlan(database, plan.submission_id)) ?? plan;
}
/**
 * Issue #225: the letter number (assigned once, in the issue year), the closer's name, and the offer currency with the locked rates: the payment screen's rule (`offerCurrencyOf`:
 * the settlement currency when it has bank details and a locked rate, else EUR), read now and frozen in the snapshot.
 */
async function letterSources(deps: FlowDeps, plan: PlanRow, issuedOn: string, nowMs: number): Promise<LetterSources> {
  const database = deps.database;
  const letterRef = await assignLetterRef(database, plan.submission_id, Number(issuedOn.slice(0, 4)), iso(nowMs));
  const closer = plan.submitted_by_user_id ? await database.prepare("SELECT name FROM account WHERE id = ?").bind(plan.submitted_by_user_id).first<{ name: string }>() : null;
  const banks = (await readPaymentSettings(database)).banks, perEur = lockedRatesOf(plan), currency = offerCurrencyOf(plan.settlement_currency, banks, perEur);
  let takenAt: string | null = plan.fx_fixed_at;
  try { takenAt = (JSON.parse(plan.fx_rates_json ?? "null") as { takenAt?: unknown } | null)?.takenAt as string ?? takenAt; } catch { /* the fixed date, else the issue day */ }
  const ms = takenAt ? Date.parse(takenAt) : NaN;
  return {
    letterRef, closerName: closer?.name ?? null, answersJson: plan.answers_json, profileJson: plan.profile_json, email: plan.player_email, country: plan.country,
    currency, perEur, ratesOn: Number.isFinite(ms) ? todayIn(deps.zone, ms) : null, fixed: fixedQuotesOf(plan),
  };
}
/** Issue #224: the letter's section 2 rows (the Line library rows of the struggles), the ticked struggles, the target regions and the passports, read now and frozen in the snapshot. */
async function snapshotSources(database: D1Database, plan: PlanRow) {
  const struggles = savedStruggles(plan.goal_struggles_json);
  let passports: string[] = [];
  try { passports = parsePassportCountries((JSON.parse(plan.profile_json ?? "null") as { passports?: unknown } | null)?.passports ?? ""); } catch { passports = []; }
  return { lines: struggles.length ? await linesFor(database, struggles) : [], struggles, regions: savedRegions(plan.goal_regions_json), passports };
}
/**
 * The letter PDF for one recipient from the snapshot: the Worker's personalised letter, or the plain letter for a legacy plan (Fallbacks). When the Worker fails, production answers
 * undefined (the step fails and is retried); elsewhere (no Worker locally) the plain letter goes out. Issue #178: the bank details of the offer currency are read from the settings
 * now; without them the letter is treated as a Worker failure (production: failed and retried, once a funds reviewer adds them).
 */
/**
 * Issue #225: the Worker's PDF is stored on its first drawing (`letter_files`) and attached again to every copy and retry drawn from the same values; while the player letter is
 * unsent a changed snapshot replaces it.
 */
async function letterAttachment(deps: FlowDeps, submissionId: string, snapshot: LetterSnapshot, input: LetterInput, audience: "player" | "copy") {
  const saved = await deps.database.prepare("SELECT s.answers_json, f.object_key FROM onboarding_submissions s LEFT JOIN letter_files f ON f.submission_id = s.id WHERE s.id = ?")
    .bind(submissionId).first<{ answers_json: string; object_key: string | null }>();
  // Issue #814: the version marked on this letter's own number; a legacy plan's plain letter has no number, so the stored letter's mark.
  const filename = letterFileName(saved?.answers_json, markedVersion(snapshot.personalised?.header?.letterRef ?? saved?.object_key ?? ""));
  const country = snapshot.personalised && deps.letterPdf ? (await deps.database.prepare("SELECT country FROM payment_plans WHERE submission_id = ?").bind(submissionId).first<{ country: string | null }>())?.country ?? "" : "";
  const values = snapshot.personalised && deps.letterPdf ? valuesFor(snapshot, audience, (await readPaymentSettings(deps.database)).banks, country) : null;
  if (values === "missing_bank") {
    log("letter_bank_details_missing");
    if (deps.environment === "production") return undefined;
  } else if (values && deps.letterPdf) {
    const bytes = await storedLetter(deps, submissionId, values, deps.letterPdf, !(await playerLetterDone(deps.database, submissionId)));
    if (bytes) return { filename, content: pdfBase64(bytes) };
    if (deps.environment === "production") return undefined;
    log("letter_pdf_plain_fallback");
  }
  return { filename, content: pdfBase64(acceptanceLetterPdf({ ...input, ...snapshotWords(snapshot, audience) })) };
}
/** The issue date and the deadline wording of the snapshot, for the plain letter and the email rows. */
const snapshotWords = (snapshot: LetterSnapshot, audience: "player" | "copy") => ({ issuedOn: snapshot.issuedOn, heldUntil: audience === "player" ? snapshot.heldUntil : snapshot.copyHeldUntil });
/** Issue #173: the email rows and body show the offer's date only (the attached letter and the portal keep the time). */
const mailWords = (snapshot: LetterSnapshot) => ({ issuedOn: snapshot.issuedOn, heldUntil: deadlineDateText(Date.parse(snapshot.deadlineAt), snapshot.zone), deadlineOn: offerDeadlineDay(snapshot), city: zoneCity(snapshot.zone) });

/**
 * Issue #337, PR D (decision 10): the letter of a changed plan version. A new snapshot from the plan as it is now (the changed program and amounts; the same deadline, reference,
 * locked rates and letter number, issued today), the letter number carrying the version mark ("FXP-ACC-2026-0012-V2"), drawn by the Worker (production: a Worker failure draws
 * nothing; elsewhere and on a legacy plan: the plain letter, its title marked with the version) and stored under its own key. The snapshot is saved on the plan only while this is
 * still the newest version, so later copies (a parent letter, the WhatsApp copy) carry it. Answers the stored key and the bytes, or null when no PDF could be drawn or stored.
 */
export async function versionLetter(deps: FlowDeps, plan: PlanRow, version: number, nowMs: number): Promise<{ key: string; bytes: Uint8Array; snapshot: LetterSnapshot } | null> {
  const database = deps.database, id = plan.submission_id, issuedOn = todayIn(deps.zone, nowMs);
  const letter = personalised(plan) ? await letterSources(deps, plan, issuedOn, nowMs) : undefined, number = letter?.letterRef ?? plan.reference;
  if (letter) letter.letterRef = versionedLetterName(letter.letterRef, version);
  const snapshot = buildSnapshot(plan, { firstName: firstNameOf(plan), issuedOn, businessZone: deps.zone, priceLine: priceLine(letterPlan(plan)), baseUrl: deps.baseUrl, ...(await snapshotSources(database, plan)), ...(letter ? { letter } : {}) });
  const values = snapshot.personalised && deps.letterPdf ? valuesFor(snapshot, "player", (await readPaymentSettings(database)).banks, plan.country) : null;
  let bytes: Uint8Array | undefined;
  if (values && values !== "missing_bank" && deps.letterPdf) bytes = await deps.letterPdf(values);
  else if (values === "missing_bank") log("letter_bank_details_missing");
  if (!bytes && (deps.environment !== "production" || !snapshot.personalised)) {
    const input = { ...letterPlan(plan), playerName: nameOf(plan), package: plan.package, windows: plan.windows, offerExpiresOn: plan.offer_expires_on, reference: plan.reference, baseUrl: deps.baseUrl };
    bytes = acceptanceLetterPdf({ ...input, ...snapshotWords(snapshot, "player"), version });
  }
  if (!bytes) { log("letter_version_pdf_failed"); return null; }
  const stored = await storeLetterVersion(deps, { submissionId: id, version, name: number, bytes, values: values && values !== "missing_bank" ? values : { reference: plan.reference, version, snapshot } });
  if (!stored) return null;
  await database.prepare("UPDATE payment_plans SET letter_snapshot_json = ? WHERE submission_id = ? AND NOT EXISTS (SELECT 1 FROM plan_versions WHERE submission_id = ? AND version > ?)")
    .bind(JSON.stringify(snapshot), id, id, version).run().catch(() => log("letter_version_snapshot_failed"));
  return { key: stored.key, bytes, snapshot };
}

/** The invitation settings of the payment flow (the set-password email is written to the evidence log, its link removed). */
export const inviteDepsOf = (deps: FlowDeps): InviteDeps => ({
  database: deps.database, mailer: withMailEvidence(deps.database, deps.mailer, "set_password"), environment: deps.environment, testRecipients: deps.testRecipients, baseUrl: deps.baseUrl,
  now: deps.now, newId: deps.newId, contact: deps.contact, ghl: deps.ghl,
});

/**
 * Issue #307, decision D4: the parent's "You're in" (design 17) with the Welcome Pack attached, for a parent already active when linked after Funds received, once per registration (`kind = 'parent_invite'`). Issue #602 (spec 6.3): the stand-alone Welcome Pack email no longer goes. No readable
 * pack: no email, a `missing` row and the admins' notice. Never throws. Answers what happened, for the staff message: "not_due" (already had their automatic pack, or its
 * missing row), "sent", "no_version" (none uploaded), or "not_sent" (the file could not be read, or the email was refused or failed).
 */
type ActiveParentPack = "not_due" | "sent" | "no_version" | "not_sent";
async function activeParentPack(deps: FlowDeps, plan: PlanRow, email: string): Promise<ActiveParentPack> {
  try {
    // Once: a parent who already had their automatic pack (or its missing row) on this registration gets no second email.
    if (await hadAutomaticPack(deps.database, plan.submission_id, "parent")) return "not_due";
    const pack = await readCurrentPack(deps), name = nameOf(plan);
    if (pack.state !== "ready") {
      if (await claimPackSend(deps, { submissionId: plan.submission_id, recipient: "parent", kind: "parent_invite", status: "missing", versionId: pack.state === "none" ? null : pack.versionId })) await packMissingAlert(deps, plan.submission_id, name);
      return pack.state === "none" ? "no_version" : "not_sent";
    }
    const sent: { outcome: Awaited<ReturnType<typeof sendLoggedResult>> } = { outcome: "failed" };
    await sendWithPack(deps, { submissionId: plan.submission_id, recipient: "parent", kind: "parent_invite", pack, waitOver: true },
      async attachments => (sent.outcome = await sendLoggedResult(deps, plan.submission_id, "parent", { ...youreInMail({ to: email, playerName: name, copy: false, parent: true, packAttached: attachments.length > 0, baseUrl: deps.baseUrl, program: packageLabel(plan.package) }), attachments }, "welcome_pack_parent")));
    return sent.outcome === "sent" ? "sent" : "not_sent";
  } catch { log("payment_parent_pack_failed"); return "not_sent"; }
}

/**
 * Issue #307: `linked_pack_sent`, `linked_pack_no_version` and `linked_pack_not_sent` are an active parent linked after Funds received (decision D4): the Welcome Pack email went,
 * no version is uploaded, or it could not go. `linked` is an active parent with no pack email due (before Funds received, or already sent).
 */
export type ParentSetupOutcome = "letter_sent" | "link_sent" | "linked" | "linked_pack_sent" | "linked_pack_no_version" | "linked_pack_not_sent" | "flagged" | "flag_off" | "no_guardian" | "failed" | "held";
/**
 * Plan 0109, Gap 5: the parent setup of one registration (at activation, and "Invite parent" on /approvals/[id]). `done` is false only when a retry may help (a failed or held send).
 * A refused or flagged parent is recorded (`parent_flagged`, the reason, no address) and done: retrying does not help. Feature switch off: no parent account is made.
 * The parent's own letter email carries the parent's own link (`getOrMintInvitation` on `parent_invite_link`); after Funds received no letter is sent, the parent gets the set-password email.
 */
export async function setupParent(deps: FlowDeps, submissionId: string, actorId: string | null = null, entered: Guardian | null = null): Promise<{ done: boolean; outcome: ParentSetupOutcome }> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)(), at = iso(nowMs);
  const plan = await loadPlan(database, submissionId);
  // Issue #270: staff may invite a parent for any registration with the email they enter (no guardian answer needed); the evidence says so, never the address.
  const guardian = entered ?? (plan ? guardianOf(plan.answers_json) : null), source = entered ? { entered: true } : {};
  if (!plan || !guardian || !plan.player_account_id) return { done: true, outcome: "no_guardian" };
  if (!(await (deps.flowEnabled ?? (() => newFlowEnabled(database, undefined)))())) {
    await record(deps, submissionId, "parent_flagged", { reason: "flag_off" }, actorId);
    return { done: true, outcome: "flag_off" };
  }
  const parent = await ensureParentAccount(database, { submissionId, playerAccountId: plan.player_account_id, playerEmail: plan.player_email, guardian, newId: deps.newId });
  if (parent.kind === "refused") { await record(deps, submissionId, "parent_flagged", { reason: parent.reason, ...source }, actorId); return { done: true, outcome: "flagged" }; }
  await record(deps, submissionId, "parent_linked", { status: parent.kind, ...source }, actorId);
  if (parent.kind === "active") {
    // Issue #307, decision D4: a parent who already has a login, linked after Funds received, gets the short Welcome Pack email once.
    const pack = plan.funds_received_at ? await activeParentPack(deps, plan, parent.account.email) : "not_due";
    return { done: true, outcome: pack === "sent" ? "linked_pack_sent" : pack === "no_version" ? "linked_pack_no_version" : pack === "not_sent" ? "linked_pack_not_sent" : "linked" };
  }
  const inviteDeps = inviteDepsOf(deps);
  if (parent.kind === "invited" || plan.funds_received_at) {
    // Another child's parent (the old link may have expired), or a letter that may no longer go: a fresh link through the one policy.
    // Issue #307: after Funds received the set-password email carries the Welcome Pack (once per registration, `kind = 'parent_invite'`). Without a readable pack it goes without
    // one, a `missing` row is written and the admins are told.
    let result: Awaited<ReturnType<typeof sendLoginLink>> = "failed";
    const send = (attachments: { filename: string; content: string }[] = []) => sendLoginLink(inviteDeps, parent.account.id, "parent_setup", { skipCooldown: true, actorId, attachments, submissionId });
    if (plan.funds_received_at) {
      const packed = await sendWithPack(deps, { submissionId, recipient: "parent", kind: "parent_invite", pack: await readCurrentPack(deps), waitOver: true }, async attachments => { result = await send(attachments); return result === "sent" ? "sent" : result === "failed" ? "failed" : "skipped"; });
      if (packed !== "wait" && packed.missing) await packMissingAlert(deps, submissionId, nameOf(plan));
    } else result = await send();
    const done = result === "in_progress" ? false : deps.environment === "production" ? result === "sent" : result !== "failed";
    return { done, outcome: result === "sent" || result === "not_sent" ? "link_sent" : result === "in_progress" ? "held" : done ? "linked" : "failed" };
  }
  const input = { ...letterPlan(plan), playerName: nameOf(plan), package: plan.package, windows: plan.windows, offerExpiresOn: plan.offer_expires_on, reference: plan.reference, baseUrl: deps.baseUrl, ...(await letterAmounts(database, plan)) };
  // Issue #152: the parent's letter is a copy, rendered from the player's (frozen) snapshot, with the deadline in the explicit zone.
  const snapshot = await letterSnapshot(deps, plan, nowMs), file = await letterAttachment(deps, submissionId, snapshot, input, "copy");
  if (!file) return { done: false, outcome: "failed" };
  const outcome = await withInviteLock(database, parent.account.id, nowMs, async () => {
    const { href } = await getOrMintInvitation(inviteDeps, parent.account.id, submissionId, "parent");
    const mail = { ...letterMail({ ...input, ...mailWords(snapshot), to: parent.account.email, copy: false, parent: true, setPasswordUrl: href }), attachments: [file], ...letterSender(deps) };
    const result = await sendLoggedResult(deps, submissionId, "parent", mail, "acceptance_letter_parent");
    if (result === "sent") await database.prepare("UPDATE payment_plans SET parent_invite_sent_at = ? WHERE submission_id = ?").bind(at, submissionId).run();
    return result;
  });
  if (outcome === "held") return { done: false, outcome: "held" };
  return { done: outcome !== "failed", outcome: outcome === "failed" ? "failed" : "letter_sent" };
}

/**
 * Issue #270: staff remove a parent's link to this registration's player. In one batch: the `parent_links` row goes, every plan of this player linked to that parent forgets the
 * parent and their pending set-password link, and `parent_unlinked` is logged on this registration with the staff member (no address). The parent account stays (it may follow
 * another child); /parent reads the links on every request, so access ends at the parent's next request. False when no parent is linked.
 */
export async function unlinkParent(deps: FlowDeps, submissionId: string, actorId: string): Promise<boolean> {
  const database = deps.database, plan = await loadPlan(database, submissionId);
  if (!plan?.parent_account_id || !plan.player_account_id) return false;
  const parentId = plan.parent_account_id, playerId = plan.player_account_id, at = iso((deps.now ?? Date.now)());
  const [, cleared] = await database.batch([
    database.prepare("DELETE FROM parent_links WHERE parent_account_id = ? AND player_account_id = ?").bind(parentId, playerId),
    database.prepare(`UPDATE payment_plans SET parent_account_id = NULL, parent_invite_link = NULL, parent_invite_id = NULL
      WHERE parent_account_id = ? AND submission_id IN (SELECT id FROM onboarding_submissions WHERE player_account_id = ?)`).bind(parentId, playerId),
    eventStatement(database, { submissionId, kind: "parent_unlinked", at, actor: actorId, detail: { parentAccountId: parentId }, newId: deps.newId }),
  ]);
  return (cleared?.meta.changes ?? 0) > 0;
}

/** The player account for the plan (created, or the existing player account for that email), linked on the submission. Another role's address is never touched. */
async function ensurePlayerAccount(deps: FlowDeps, plan: PlanRow, name: string) {
  const database = deps.database, email = plan.player_email.trim().toLowerCase();
  const find = () => database.prepare("SELECT id, role, status, name, email FROM account WHERE email = ? COLLATE NOCASE").bind(email).first<{ id: string; role: string; status: string; name: string; email: string }>();
  let account = await find(), existing = true;
  if (!account) {
    existing = false;
    await database.prepare("INSERT OR IGNORE INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) VALUES (?,?,?,0,'player','invited',1,0)")
      .bind((deps.newId ?? (() => crypto.randomUUID()))(), name || email.split("@")[0], email).run();
    account = await find();
  }
  if (!account || !can(account, "player.self")) { log("payment_account_not_player"); return null; }
  if (account.status === "disabled") {
    await database.prepare("UPDATE account SET status='invited',password_reset_required=1,emailVerified=0,updatedAt=CURRENT_TIMESTAMP WHERE id=? AND role='player'").bind(account.id).run();
    account = { ...account, status: "invited" };
  }
  await database.prepare("UPDATE onboarding_submissions SET player_account_id = ? WHERE id = ? AND (player_account_id IS NULL OR player_account_id = ?)").bind(account.id, plan.submission_id, account.id).run();
  return { ...account, existing };
}

/* ---------- Reviewer alerts (item 16) ---------- */

/** In-app notice and email to every funds reviewer; the Player Approvers when no reviewer is set yet. Never throws. */
export async function alertReviewers(deps: FlowDeps, plan: PlanRow, kind: "proof" | "split" | "card" | "due_date", reason?: string, seq = 1) {
  try {
    const database = deps.database, at = iso((deps.now ?? Date.now)());
    let { results } = await database.prepare("SELECT id, email FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1").all<{ id: string; email: string }>();
    if (!results.length) results = (await database.prepare("SELECT id, email FROM account WHERE role = 'admin' AND status = 'active' AND is_player_approver = 1").all<{ id: string; email: string }>()).results;
    if (!results.length) { log("payment_alert_no_recipient"); return; }
    const name = nameOf(plan) || "A player", href = `/approvals/${plan.submission_id}`;
    const title = kind === "proof" ? `${seq > 2 || (seq === 2 && scheduleOf(plan)) ? `Instalment ${seq} proof` : seq === 2 ? "Second payment proof" : "Proof of payment"} from ${name}` : kind === "split" ? `${plan.price_override === 1 ? "Custom price" : "Split"} to approve for ${name}` : kind === "due_date" ? `Payment date change from ${name}` : `Card request from ${name}`;
    const body = kind === "proof" ? "Check the bank for the payment reference, then record the payment." : kind === "split" ? "The split is not the default. Nothing goes to the player until you approve it."
      : kind === "due_date" ? "The player asked for a different second payment date. Approve or decline it with a reason." : "Approve with a Shopify invoice link, decline with a reason, or contact the player first. Target: 12 hours.";
    await database.batch(results.map(row => database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), row.id, `payment_${kind}`, title, body, href, at)));
    const reviewUrl = new URL(href, deps.baseUrl).href;
    await Promise.all(results.map(row => sendLogged(deps, plan.submission_id, "admin", reviewerAlertMail({ to: row.email, kind, playerName: name, reviewUrl, amountMinor: kind === "proof" ? dueOf(plan, seq) : undefined, reason, seq }), `alert_${kind}`)));
    await record(deps, plan.submission_id, "reviewer_alerted", { kind, recipients: results.length, ...(kind === "proof" ? { seq } : {}) });
  } catch { log("payment_alert_failed"); }
}

/* ---------- Player: gate, terms, payment screen, proof ---------- */

/** `actorId` (issue #605): the guardian's own account when a guardian acts for this player; every record of who did it names it (`actorIdOf`). */
export type PlayerSession = { id: string; actorId?: string; role: string; status: string; mustChangePassword?: boolean | null };
/** The player's newest registration, for the gate: null without one. */
export async function playerFlowRecord(database: D1Database, accountId: string) {
  const row = await database.prepare(`SELECT s.id, s.flow_version, s.status, EXISTS (SELECT 1 FROM invoice_details d WHERE d.submission_id = s.id) AS details
    FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id
    WHERE s.player_account_id = ? ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(accountId).first<{ id: string; flow_version: number; status: string; details: number }>();
  return row ? { submissionId: row.id, flowVersion: row.flow_version, status: row.status, invoiceDetails: row.details === 1 } : null;
}
/** Where the (app) layout and the player APIs send this account, or null (no redirect). */
export async function playerRedirect(database: D1Database, user: PlayerSession): Promise<string | null> {
  if (!can(user, "player.self")) return null;
  try { return playerGate(await playerFlowRecord(database, user.id)); }
  catch { log("payment_gate_failed"); return null; }
}
export const playerPlan = async (database: D1Database, accountId: string) => {
  const found = await playerFlowRecord(database, accountId);
  return found && found.flowVersion === 2 ? loadPlan(database, found.submissionId) : null;
};

export type PaymentScreen = {
  status: PlanStatus; statusLabel: string; playerText: string;
  expiresOn: string; expiresText: string; expired: boolean;
  /**
   * Issue #185: on an expired unpaid offer with no proof, what the player can do: request the one reopen ("available"), wait for it ("requested"), or speak with their closer once
   * it is used ("used"). Null when the offer is open, paid or has a proof. `expiredOn` is the day it ended, DD/MM/YYYY in the offer's zone.
   */
  reopen: ReopenState | null; expiredOn: string;
  /** Issue #152: the offer ends at an exact time (expiresText names it and its zone), not at the end of a day. */
  timed?: boolean;
  /** Issue #173: the offer deadline (UTC ms) for the portal's live countdown. */
  deadlineMs?: number;
  packageLabel: string; windows: string; /** Issue #789: the target sentence of window 2 for "You're in"; empty for One Window or without an ideal level. */ target: string;
  price: string; standardPrice: string; saving: string; priceLine: string;
  split: { first: string; secondText: string } | null;
  /**
   * Issue #180: every currency the player can pay in (FXP bank details and a locked rate; EUR always), each with its amounts at the locked rate, worked out here. The block marked
   * `primary` is the offer currency. Switching currency on the screen only shows another block: no request, so it cannot fail or change the price.
   */
  banks: BankBlock[]; reference: string;
  canUpload: boolean;
  /** Owner decision (11 Dec 2026): the Terms of Service are not accepted yet, so the proof's "I sent it" tick accepts them (the first acceptance is kept). */
  termsOpen: boolean;
  /**
   * Issue #178: "I paid in full" on a split offer: the full bank transfer price the proof is sent against, null when not offered. Issue #180: `amounts` is that price in each
   * currency the player can pay in, at the locked rate, for the tick.
   */
  payInFull: { amount: string; amounts: Partial<Record<string, string>> } | null;
  amountStillDue: string | null; rejection: string | null;
  /** UI refresh: the receipt shown in "Payment sent": the first payment's amount and the date its latest proof was uploaded (null before any upload). */
  sent: { amount: string; onText: string | null };
  /**
   * A card request made before issue #180, or a card link a funds reviewer issued: `invoiceUrl` shows in Card link sent; `price` is the card price (the link's own price, or the standard
   * price of an older request); `declined` is the reason of the last declined request (Awaiting payment). Players cannot ask for card any more.
   */
  card: { split: boolean; invoiceUrl: string | null; declined: string | null; returned: boolean; price: string; /** UI refresh: the latest request's reason and date, for the Card requested receipt. */ reasonLabel: string; requestedText: string | null };
  /** Issue #180: the Terms of Service page the final tick links to. Issue #364: no WhatsApp link for player screens. Issue #428: no Revolut tag. */
  termsPath: string;
  /** Phase 3: the second split payment at Funds received (upload from this screen), null otherwise. */
  second: { amount: string; dueOn: string | null; dueText: string; banks: BankBlock[]; canUpload: boolean; uploaded: boolean; recorded: boolean; rejection: string | null; stillDue: string | null;
    /** Issue #174: "Second payment", or "Instalment 3 of 4" in a Custom plan. */ title: string;
    /**
     * Issue #363 (R2 §5.2, split to full after the first payment): the rest of the plan, payable now with the same reference and bank details ("Pay your balance now"), while
     * the last part is open and no proof waits. Null otherwise (a Custom plan's earlier instalments are paid one by one).
     */
    balance: string | null;
    /**
     * Issue #186: overdue from the day after its due date until it is recorded in full (`secondPaymentOverdue`); "Need a different date?" (`canRequestDate`: a plain split, not
     * recorded in full, no request open) and the latest request with its answer.
     */
    overdue: boolean; canRequestDate: boolean; dateRequest: DueDateRequestView | null; /** The earliest date a request may ask for (tomorrow, offer zone). */ dateMin: string } | null;
  /**
   * Issue #186: the second payment date picker of the first proof ("What did you pay?" on a plain Split that needs the pick, not paid in full): tomorrow to 6 weeks in the offer's
   * zone, 4 weeks highlighted; `value` keeps a date picked with a rejected proof while it is still in range. Null when no pick applies (older plans, Custom plans, paid in full).
   */
  secondPick: { min: string; max: string; highlight: string; value: string; amount: string } | null;
  /** Issue #186: when the plan became fully paid (`club_outreach_started_at`), else null. */
  clubOutreachStartedAt: string | null;
  /**
   * Issue #359: the player's open "Request a change to my plan" (the button then reads "Change requested"), or null. Issue #226's "Add window 2 before you pay" card is gone:
   * the player cannot change their own plan.
   */
  planChangeRequest: PlanChangeRequestView | null;
  /**
   * Issue #449 (R2 §5.2): after a change from paying in full to a split, "Your plan changed from €2,500.00 in full to €2,600.00 in 2 payments." in the agreed currency, until a
   * proof is sent or funds are received. Null otherwise (other changes, no change).
   */
  planChanged: string | null;
};
/** Issue #186: a "Need a different date?" request as the player and the reviewer see it. */
export type DueDateRequestView = { id: string; requestedOn: string; currentOn: string | null; reason: string; status: "open" | "approved" | "declined" | "replaced"; requestedAt: string; actedAt: string | null; declineReason: string | null };
type DueDateRequestRow = { id: string; requested_on: string; current_on: string | null; reason: string; status: "open" | "approved" | "declined"; requested_at: string; acted_at: string | null; decline_reason: string | null; replaced_at: string | null };
const dueRequestView = (row: DueDateRequestRow | null): DueDateRequestView | null => row ? { id: row.id, requestedOn: row.requested_on, currentOn: row.current_on, reason: row.reason, status: row.replaced_at ? "replaced" : row.status, requestedAt: row.requested_at, actedAt: row.acted_at, declineReason: row.decline_reason } : null;
const latestDueRequest = (database: D1Database, id: string) => database.prepare("SELECT id, requested_on, current_on, reason, status, requested_at, acted_at, decline_reason, replaced_at FROM due_date_requests WHERE submission_id = ? ORDER BY requested_at DESC, rowid DESC LIMIT 1").bind(id).first<DueDateRequestRow>();

/**
 * A payment can be recorded in parts (a short transfer, then the rest): the recorded rows of one payment (`seq`) add up, and at most one proof waits to be recorded
 * (migration 0034). A payment is covered when its recorded total reaches the amount due.
 */
export type PaymentPart = { seq: number; amount_minor: number | null; rejected_at: string | null; reject_reason: string | null; uploaded_at: string | null; recorded_at: string | null };
export const recordedMinor = (rows: readonly Pick<PaymentPart, "seq" | "amount_minor" | "rejected_at" | "recorded_at">[], seq: number) =>
  rows.filter(row => row.seq === seq && !row.rejected_at && row.recorded_at).reduce((sum, row) => sum + (row.amount_minor ?? 0), 0);
/**
 * Issue #594 (R3.1 spec 4.3): the amount due is the amount in the currency shown on the payment screen, so the tolerance decision judges money received in another currency at the
 * rate locked on the offer (what the family was told to send), not at the market rate Airwallex or Revolut gave. `judgedPartOf(plan)` answers the euro value a part counts for in
 * that decision: a part received in a currency with a locked rate is its received amount at that rate (or exactly its fixed price); any other part is its booked euro amount.
 * Booking still uses the actual euros (`amount_minor`); only the tolerance decision (accepted or short, the write-off and email 28) reads this value.
 */
export type JudgedPart = { amount_minor: number | null; currency?: string | null; received_minor?: number | null };
export function judgedPartOf(plan: Pick<PlanRow, "fx_rates_json" | "fx_currency" | "fx_rate">): (part: JudgedPart) => number {
  const rates = lockedRatesOf(plan), fixed = fixedQuotesOf(plan);
  return part => {
    const rate = part.currency && part.currency !== "EUR" ? rates[part.currency as BankCurrency] : undefined;
    return rate && part.received_minor ? receivedEurMinor(part.received_minor, part.currency!, rate, fixed) : part.amount_minor ?? 0;
  };
}
/** The judged total (see `judgedPartOf`) of the recorded, not voided parts of instalment `seq`. */
export function judgedMinor(rows: readonly (Pick<PaymentPart, "seq" | "rejected_at" | "recorded_at"> & JudgedPart)[], seq: number, plan: Pick<PlanRow, "fx_rates_json" | "fx_currency" | "fx_rate">): number {
  const judge = judgedPartOf(plan);
  return rows.filter(row => row.seq === seq && !row.rejected_at && row.recorded_at).reduce((sum, row) => sum + judge(row), 0);
}
/** The recorded, not voided parts of instalment `seq` from the database, with what the judged decision reads; `exclude` leaves one payment out (a part being voided), `cardOnly` counts card parts only. */
export async function partsOf(database: D1Database, submissionId: string, seq: number, options: { cardOnly?: boolean; exclude?: string } = {}) {
  const { results } = await database.prepare(`SELECT id, seq, amount_minor, currency, received_minor, rejected_at, recorded_at FROM plan_payments WHERE submission_id = ? AND seq = ? AND rejected_at IS NULL AND recorded_at IS NOT NULL${options.cardOnly ? " AND method = 'card'" : ""}`)
    .bind(submissionId, seq).all<{ id: string; seq: number; amount_minor: number | null; currency: string | null; received_minor: number | null; rejected_at: string | null; recorded_at: string | null }>();
  return results.filter(row => row.id !== options.exclude);
}
/** The recorded (booked) and judged totals of instalment `seq` from the database (see `partsOf` for the options). */
export async function judgedOf(database: D1Database, plan: Pick<PlanRow, "submission_id" | "fx_rates_json" | "fx_currency" | "fx_rate">, seq: number, options: { cardOnly?: boolean; exclude?: string } = {}): Promise<{ recorded: number; judged: number }> {
  const rows = await partsOf(database, plan.submission_id, seq, options);
  return { recorded: recordedMinor(rows, seq), judged: judgedMinor(rows, seq, plan) };
}
/**
 * Issue #594: whether instalment `seq` is covered, the one answer for "can the family still pay it": the judged total (see `judgedPartOf`) reaches the amount due less the `allowance`
 * (the plan's `next_due_allowance_minor`, 0 for the first payment). The allowance is set only when the tolerance accepted the instalment (`paidInFullStatements`) and then covers both
 * the booked and the judged shortfall, so money the market valued above the locked rate never covers an instalment the tolerance called short.
 */
export const instalmentCovered = (rows: readonly (Pick<PaymentPart, "seq" | "rejected_at" | "recorded_at"> & JudgedPart)[], seq: number, plan: Pick<PlanRow, "fx_rates_json" | "fx_currency" | "fx_rate">, due: number, allowance: number) =>
  judgedMinor(rows, seq, plan) >= due - allowance;
/**
 * The tolerance for the SQL checks that read the booked recorded total (`recordedSql(seq) + tolerance >= due`): the tolerance moved by what the judged total is above the booked one,
 * so those checks agree with the judged decision. Equals `tolerance` when every part is in euros.
 */
export const graceMinor = (tolerance: number, judged: number, recorded: number) => tolerance + judged - recorded;

/** The SQL of a payment's recorded total, for conditional writes. Binds: the submission id. */
export const recordedSql = (seq: number | string, cardOnly = false) => `(SELECT COALESCE(SUM(amount_minor), 0) FROM plan_payments WHERE submission_id = ? AND seq = ${seq} AND rejected_at IS NULL AND recorded_at IS NOT NULL${cardOnly ? " AND method = 'card'" : ""})`;

/**
 * Issue #174: a Custom plan's next instalment opens once instalment `seq` is recorded in full (in the same batch, after the claim `eventId`): next_seq, its amount and its due
 * date move on, and the reminder and overdue stamps start again for it (the reminder keys hold the due date, so each instalment gets its own). The event
 * `instalment_due_set` is the seam for the GHL "instalment due date set" event after the cutover (story: GHL events). Nothing for a plain split or the last instalment.
 */
function advanceStatements(database: D1Database, plan: PlanRow, seq: number, at: string, eventId: string): D1PreparedStatement[] {
  const schedule = scheduleOf(plan), next = schedule?.[seq];
  if (!schedule || !next || seq !== plan.next_seq) return [];
  const claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
  return [
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'instalment_due_set',NULL,? FROM payment_plans WHERE submission_id = ? AND next_seq = ?
      AND ${recordedSql(seq)} >= ${nextDueSql("payment_plans")} AND ${claimed}`)
      .bind(crypto.randomUUID(), plan.submission_id, at, JSON.stringify({ seq: seq + 1, of: schedule.length, amount: euro(next.amountMinor), dueOn: next.dueOn }), plan.submission_id, seq, plan.submission_id, eventId),
    database.prepare(`UPDATE payment_plans SET next_seq = ?, next_due_minor = ?, next_due_allowance_minor = 0, split_due_date = ?, second_reminder_7d_at = NULL, second_reminder_2d_at = NULL, second_reminder_due_at = NULL,
        overdue_flag_at = NULL, overdue_cleared_at = NULL, updated_at = ?
      WHERE submission_id = ? AND next_seq = ? AND ${recordedSql(seq)} >= ${nextDueSql("payment_plans")} AND ${claimed}`)
      .bind(seq + 1, next.amountMinor, next.dueOn, at, plan.submission_id, seq, plan.submission_id, eventId),
  ];
}

/** The first payment is short in Proof uploaded: part of it recorded, not all, and no proof waiting (review round 4, item 4). Another proof may then be sent. */
const firstShort = (rows: readonly PaymentPart[], due: number) => {
  const received = recordedMinor(rows, 1);
  return received > 0 && received < due && !rows.some(row => row.seq === 1 && !row.rejected_at && !row.recorded_at);
};
/** Issue #897: the same for a plan: in Proof uploaded, the payment step then asks for the rest of the first payment. */
export const firstPaymentShort = async (database: D1Database, plan: PlanRow): Promise<boolean> =>
  firstShort((await database.prepare("SELECT seq, amount_minor, currency, received_minor, rejected_at, uploaded_at, recorded_at FROM plan_payments WHERE submission_id = ? AND seq = 1").bind(plan.submission_id).all<PaymentPart>()).results, dueOf(plan, 1));

/** The open staff-issued card link (issue #180), if any. */
type CardLinkRow = { id: string; submission_id: string; invoice_url: string; price_minor: number; reason: string; issued_by: string; issued_at: string; cancelled_at: string | null; closed_at: string | null };
const openCardLink = (database: D1Database, id: string) => database.prepare("SELECT * FROM card_links WHERE submission_id = ? AND closed_at IS NULL").bind(id).first<CardLinkRow>();

/**
 * The payment screen for the signed-in player. Issue #180: an offer made since locks its rates when it is made (`fx_rates_json`); an older offer fixes its rate the first time the
 * instructions show (item 17), conditionally, so two tabs agree. The first view is logged either way. Null when the account has no new-flow registration.
 */
export async function paymentScreen(deps: FlowDeps, user: PlayerSession): Promise<PaymentScreen | null> {
  const plan = await playerPlan(deps.database, user.id);
  return plan ? planPaymentScreen(deps, plan, actorIdOf(user)) : null;
}

/**
 * The payment screen of one plan, for the player (`paymentScreen`; for a guardian, the child they act for, issue #605). `viewerId` is the signed-in account; it is the actor of the
 * one write here (the rate fixed on first sight).
 */
export async function planPaymentScreen(deps: FlowDeps, found: PlanRow, viewerId: string): Promise<PaymentScreen | null> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)();
  let plan = found;
  if (!isPlanStatus(plan.status)) return null;
  const settings = await readPaymentSettings(database);
  if (!plan.fx_fixed_at) {
    const legacy = !plan.fx_rates_json, at = iso(nowMs);
    const currency = legacy ? fxCurrencyFor(plan.settlement_currency, settings.banks, settings.rates) : null;
    const fixed = await database.prepare("UPDATE payment_plans SET fx_currency = ?, fx_rate = ?, fx_fixed_at = ?, updated_at = ? WHERE submission_id = ? AND fx_fixed_at IS NULL")
      .bind(currency, currency ? settings.rates[currency]! : null, at, at, plan.submission_id).run();
    if (fixed.meta.changes === 1) await record(deps, plan.submission_id, "payment_screen_shown", legacy ? { fxCurrency: currency ?? "EUR" } : { fxCurrency: offerCurrencyOf(plan.settlement_currency, settings.banks, lockedRatesOf(plan)), locked: true }, viewerId);
    plan = (await loadPlan(database, plan.submission_id))!;
  }
  const rates = lockedRatesOf(plan), fixed = fixedQuotesOf(plan);
  const payments = await database.prepare("SELECT seq, amount_minor, currency, received_minor, rejected_at, reject_reason, uploaded_at, recorded_at FROM plan_payments WHERE submission_id = ? ORDER BY created_at DESC")
    .bind(plan.submission_id).all<PaymentPart & JudgedPart>();
  // Review round 5, item 1: a proof waiting (not recorded) differs from a recorded part. Only a waiting proof stops another upload.
  const firstOpen = payments.results.find(row => row.seq === 1 && !row.rejected_at), firstPending = payments.results.find(row => row.seq === 1 && !row.rejected_at && !row.recorded_at);
  const lastRejected = payments.results.find(row => row.seq === 1 && row.rejected_at), lastFirst = payments.results.find(row => row.seq === 1);
  const status = plan.status as PlanStatus, expired = deadlinePassed(plan, deps.zone, nowMs);
  const schedule = plan.paid_in_full_card !== 1 ? scheduleOf(plan) : null;
  const second = await secondPayment(database, plan), secondState = second && await secondNow(database, plan, second, { zone: deps.zone, nowMs });
  // Issue #777: the date picker comes with the first proof, so once the first payment is in, a plan with no date no longer promises it.
  const pickWhen = !secondState ? PICK_WHEN : secondState.videoDone ? "on a date our team agrees with you" : VIDEO_WHEN;
  // Issue #174: a Custom plan lists its later instalments with their dates.
  const split = plan.payment_option === "split" && plan.split_first_minor && plan.split_second_minor && plan.paid_in_full_card !== 1 && !plan.paid_in_full_at
    ? { first: euro(plan.split_first_minor), secondText: schedule ? scheduleText(schedule.slice(1), playerDate) : secondDueText({ splitSecondMinor: plan.split_second_minor, ...dueInput(plan) }, playerDate, euro, pickWhen) } : null;
  // Issue #594: the balance is what is short of the amount due in the currency shown (money in another currency counts at the locked rate, `judgedPartOf`); `received` keys the balance emails.
  const due = dueOf(plan, 1), received = recordedMinor(payments.results, 1), judgedFirst = judgedMinor(payments.results, 1, plan);
  // Review round 3, item 5: after a short recorded part the instructions ask for the remaining balance (EUR, and each other currency at the locked rate, rounded up), not the full instalment.
  const firstLeft = Math.max(due - judgedFirst, 0);
  // In Proof uploaded the block is only for the rest of the first payment (round 4, item 4).
  const amounts = split && plan.status !== "proof_uploaded" ? [firstLeft, ...(schedule ? schedule.slice(1).map(item => item.amountMinor) : [plan.split_second_minor!])] : [firstLeft];
  const today = offerToday(plan, deps.zone, nowMs), secondDay = todayIn(secondZone(plan, plan.offer_zone ?? deps.zone), nowMs);
  // Issue #758: a plain Split's card waits for the video, unless there is something to finish or money is asked for.
  const card = !!secondState?.card;
  // Issue #344, #594: the balances asked of the player ("<seq>:<recorded EUR total>"): a short payment over the tolerance has its email 28 sent at once, so its open task counts (and a task closed by the old Request balance).
  const requested = new Set((await database.prepare("SELECT seq, eur_minor FROM payment_tasks WHERE submission_id = ? AND kind = 'short_payment' AND (status = 'open' OR outcome = 'balance_requested')").bind(plan.submission_id)
    .all<{ seq: number; eur_minor: number }>().catch(() => ({ results: [] as { seq: number; eur_minor: number }[] }))).results.map(row => `${row.seq}:${row.eur_minor}`));
  const dateRequest = second ? dueRequestView(await latestDueRequest(database, plan.submission_id)) : null;
  const [lastCard, link] = await Promise.all([
    database.prepare("SELECT action, decline_reason, invoice_url, invoice_cancelled_at, closed_at, reason, requested_at FROM card_requests WHERE submission_id = ? ORDER BY requested_at DESC, rowid DESC LIMIT 1")
      .bind(plan.submission_id).first<{ reason: string | null; requested_at: string | null; action: string | null; decline_reason: string | null; invoice_url: string | null; invoice_cancelled_at: string | null; closed_at: string | null }>(),
    openCardLink(database, plan.submission_id),
  ]);
  // A staff-issued card link (issue #180) wins over an older request: its link shows until the invoice is cancelled.
  const invoiceUrl = status !== "card_link_sent" ? null : link ? (link.cancelled_at ? null : link.invoice_url)
    : lastCard && !lastCard.closed_at && !lastCard.invoice_cancelled_at ? lastCard.invoice_url : null;
  return {
    status, statusLabel: PLAN_STATUS_LABEL[status], playerText: PLAYER_STATUS_TEXT[status],
    // Issue #152: a timed offer shows its exact time and zone; a date-only plan keeps the date (and the end-of-day wording).
    expiresOn: plan.offer_expires_on, expiresText: playerDeadlineText(plan, playerDate) ?? playerDate(plan.offer_expires_on), timed: !!plan.offer_deadline_at, expired,
    deadlineMs: effectiveDeadlineMs(plan, deps.zone),
    reopen: expired && (PAYMENT_ONLY as readonly string[]).includes(status) && !plan.funds_received_at && !payments.results.some(row => !row.rejected_at) ? reopenState(plan) : null,
    expiredOn: plan.offer_deadline_at && plan.offer_zone ? playerDate(iso(Date.parse(plan.offer_deadline_at) - 60_000), plan.offer_zone) : playerDate(plan.offer_expires_on),
    packageLabel: packageLabel(plan.package), windows: plan.windows, target: plan.package === "two_window" ? targetSentence(plan.pw_window2_level ?? "") : "",
    price: euro(plan.bt_price_minor), standardPrice: euro(plan.standard_price_minor), saving: euro(plan.saving_minor), priceLine: priceLine(letterPlan(plan)),
    split, banks: bankBlocks(settings.banks, { settlement: plan.settlement_currency, rates, amountsMinor: amounts, fixed, country: plan.country }), reference: plan.reference,
    // Review round 4, item 4: a short first payment in Proof uploaded takes another proof (the rest) once no proof waits; the bank block shows the remaining balance.
    canUpload: (status === "awaiting_payment" && !expired && !firstPending) || (status === "proof_uploaded" && firstShort(payments.results, due)),
    termsOpen: !plan.terms_accepted_at,
    // Issue #178: on a 2-payment split the first proof may be sent against the full-price quote ("I paid in full"); issue #180: quoted in every currency the player can pay in.
    // Issue #174: the full price is the Price Book's (`fullPriceMinor`); a Custom schedule has no pay-in-full choice (as its letter has no pay-in-full line).
    payInFull: split && !schedule && status === "awaiting_payment" && !expired && !firstPending ? {
      amount: euro(fullPriceMinor(plan)),
      amounts: Object.fromEntries(payableCurrencies(settings.banks, rates).map(currency => [currency, moneyMinor(quoteMinor(fullPriceMinor(plan), currency, rates, fixed)!, currency)])),
    } : null,
    // Issue #344: "Balance due" shows only after a funds reviewer requested the balance (on the recorded total now); a short payment alone tells the player nothing yet.
    amountStillDue: received > 0 && judgedFirst < due && requested.has(`1:${received}`) ? euro(due - judgedFirst) : null,
    sent: { amount: euro(due), onText: firstOpen?.uploaded_at ? playerDate(firstOpen.uploaded_at.slice(0, 10)) : null },
    rejection: status === "awaiting_payment" && lastRejected?.reject_reason ? lastRejected.reject_reason
      : status === "proof_uploaded" && lastFirst?.rejected_at && lastFirst.reject_reason && firstShort(payments.results, due) ? lastFirst.reject_reason : null,
    card: {
      split: plan.payment_option === "split" && plan.paid_in_full_card !== 1, price: euro(link?.price_minor ?? fullPriceMinor(plan)),
      reasonLabel: link ? "" : cardReasonLabel(lastCard?.reason ?? null), requestedText: !link && lastCard?.requested_at ? playerDate(lastCard.requested_at.slice(0, 10)) : null,
      invoiceUrl,
      declined: status === "awaiting_payment" && lastCard?.action === "declined" ? lastCard.decline_reason : null,
      returned: status === "awaiting_payment" && lastCard?.action === "returned",
    },
    termsPath: TERMS_PATH,
    second: second && card ? {
      amount: euro(second.amountMinor), dueOn: second.dueOn, dueText: second.dueOn ? `${euro(second.amountMinor)} due on ${playerDate(second.dueOn)}` : secondDueText({ splitSecondMinor: second.amountMinor, ...dueInput(plan) }, playerDate, euro, pickWhen),
      banks: bankBlocks(settings.banks, { settlement: plan.settlement_currency, rates, amountsMinor: [Math.max(second.amountMinor - second.recordedMinor, 0)], fixed, country: plan.country }),
      canUpload: second.canUpload, uploaded: !!second.uploadedAt, recorded: !!second.recordedAt, rejection: second.rejection,
      balance: second.seq === second.of && second.canUpload ? euro(Math.max(second.amountMinor - second.recordedMinor, 0)) : null,
      stillDue: second.recordedMinor > 0 && !second.recordedAt && requested.has(`${second.seq}:${second.bookedMinor}`) ? euro(second.amountMinor - second.recordedMinor) : null, title: instalmentTitle(second),
      overdue: secondPaymentOverdue({ second: { dueOn: second.dueOn, recorded: !!second.recordedAt } }, secondDay),
      canRequestDate: !second.recordedAt && !schedule && !!second.dueOn && dateRequest?.status !== "open", dateRequest, dateMin: addDays(secondDay, 1),
    } : null,
    // Issue #186: the picker shows only while the first proof can be sent on a plan that needs the pick.
    secondPick: pickApplies(plan) && status === "awaiting_payment" && !expired && !firstPending ? (() => {
      const bounds = pickBounds(today);
      return { ...bounds, value: plan.split_due_date && pickOk(plan.split_due_date, today) ? plan.split_due_date : "", amount: euro(plan.split_second_minor!) };
    })() : null,
    clubOutreachStartedAt: plan.club_outreach_started_at,
    planChangeRequest: await openPlanChangeRequest(database, plan.submission_id),
    planChanged: status === "awaiting_payment" && !plan.funds_received_at && !payments.results.some(row => !row.rejected_at)
      ? await fullToSplitChange(database, plan).then(totals => totals ? planChangedNote(totals) : null) : null,
  };
}

/** "Second payment" for a plain split, "Instalment 3 of 4" for a Custom plan (issue #174). */
export const instalmentTitle = (second: Pick<SecondPayment, "seq" | "of">) => second.of > 2 ? `Instalment ${second.seq} of ${second.of}` : "Second payment";

/** Issue #180: the answer of the two player endpoints this issue removes. Nothing is read or written. */
const gone = (error: string) => json({ error }, 410);
/**
 * Issue #181: claims the player's first sight of "You're in" after the funds are received. True once only (a conditional write on `youre_in_seen_at`), so Home opens step 1 by itself
 * on that first load and never again.
 */
export async function claimYoureIn(deps: FlowDeps, accountId: string): Promise<boolean> {
  const found = await playerFlowRecord(deps.database, accountId);
  if (!found || found.flowVersion !== 2) return false;
  const at = iso((deps.now ?? Date.now)());
  const result = await deps.database.prepare("UPDATE payment_plans SET youre_in_seen_at = ? WHERE submission_id = ? AND youre_in_seen_at IS NULL AND funds_received_at IS NOT NULL").bind(at, found.submissionId).run();
  return result.meta.changes === 1;
}

/**
 * POST /api/player/payment/card: closed by issue #180 (no card on request). It answers 410 and writes nothing. A funds reviewer can issue a card link directly
 * (`issue_card_link`). Requests made before stay readable and actionable by staff.
 */
export async function requestCard(request: Request, deps: FlowDeps, user: PlayerSession | null): Promise<Response> {
  void request; void deps; void user;
  return gone("Payment is by bank transfer. If you can't pay by transfer, message the team from your payment screen.");
}

/** POST /api/player/payment/terms: closed by issue #180. The Terms of Service are accepted in the final tick of the proof upload; this answers 410 and writes nothing. */
export async function acceptTerms(request: Request, deps: FlowDeps, user: PlayerSession | null): Promise<Response> {
  void request; void deps; void user;
  return gone("Tick the box in the last step of your payment screen to agree to the Terms of Service.");
}

/** A split's second payment (phase 3), once the first funds are in: null when there is none (pay in full, a card switch, or not yet Funds received). */
export type SecondPayment = { amountMinor: number; dueOn: string | null; uploadedAt: string | null; recordedAt: string | null; recordedMinor: number; /** The booked euros (issue #594: `recordedMinor` is the judged total). */ bookedMinor: number; rejection: string | null; canUpload: boolean;
  /** Issue #174: the instalment now payable (2 for a plain split; 2 to 12 for a Custom plan) and how many there are. */ seq: number; of: number };
/** Issue #178: a split paid in full ("I paid in full", `paid_in_full_at`) has no second payment either. */
export const hasSecondPayment = (plan: Pick<PlanRow, "payment_option" | "paid_in_full_card" | "paid_in_full_at" | "split_second_minor">) => plan.payment_option === "split" && plan.paid_in_full_card !== 1 && !plan.paid_in_full_at && (plan.split_second_minor ?? 0) > 0;
/**
 * Issue #762: when the player chose to pay the instalment now payable early, or null. The mark names an instalment and its amount due, so one made before the plan changed, or for
 * an earlier instalment of a Custom plan, no longer counts.
 */
export async function payEarlyChosenAt(database: D1Database, plan: Pick<PlanRow, "submission_id" | "next_seq" | "next_due_minor" | "split_second_minor">): Promise<string | null> {
  const row = await database.prepare("SELECT pay_early_at AS at FROM payment_plan_extras WHERE submission_id = ? AND pay_early_seq = ? AND pay_early_due_minor = ?")
    .bind(plan.submission_id, plan.next_seq, plan.next_due_minor ?? plan.split_second_minor).first<{ at: string | null }>();
  return row?.at ?? null;
}
export async function secondPayment(database: D1Database, plan: PlanRow): Promise<SecondPayment | null> {
  if (plan.status !== "funds_received" || !hasSecondPayment(plan)) return null;
  const seq = plan.next_seq ?? 2, schedule = scheduleOf(plan);
  const { results } = await database.prepare("SELECT seq, amount_minor, currency, received_minor, uploaded_at, recorded_at, rejected_at, reject_reason FROM plan_payments WHERE submission_id = ? AND seq = ? ORDER BY created_at DESC, rowid DESC")
    .bind(plan.submission_id, seq).all<PaymentPart & JudgedPart>();
  // Item 8 for the second payment: a short recording does not cover it. The amount still due stays on the screen, the reminders and flags go on, and the payer can send another proof.
  // Issue #174: with a Custom schedule this is the instalment now payable; the next one opens once this one is recorded in full.
  const amount = plan.next_due_minor ?? plan.split_second_minor!, recorded = recordedMinor(results, seq), covered = instalmentCovered(results, seq, plan, amount, plan.next_due_allowance_minor ?? 0);
  const pending = results.find(row => !row.rejected_at && !row.recorded_at), lastRecorded = results.find(row => !row.rejected_at && row.recorded_at);
  return {
    amountMinor: amount, dueOn: secondDueOn(dueInput(plan)),
    uploadedAt: pending?.uploaded_at ?? null, recordedAt: covered ? lastRecorded?.recorded_at ?? null : null,
    // Issue #594: the balance reads the judged total (money in another currency at the locked rate), as the tolerance decision does.
    recordedMinor: judgedMinor(results, seq, plan), bookedMinor: recorded,
    rejection: !pending && results[0]?.rejected_at ? results[0].reject_reason : null, canUpload: !pending && !covered, seq, of: schedule?.length ?? 2,
  };
}

const PROOF_PARTS = new Set(["proof", "terms", "currency", "payInFull", "secondDueOn"]);
export const SENT_TICK_REQUIRED = "Tick the box to confirm you sent the payment and agree to the Terms of Service.";
/** Issue #186: the picker's messages (the same on the screen and from the server). */
export const PICK_REQUIRED = "Choose the date of your second payment.";
export const PICK_RANGE = "Choose a date from tomorrow to 6 weeks from today.";
/**
 * POST /api/player/payment/proof (multipart: `proof`, `terms`, optional `currency`). The first payment's proof in Awaiting payment, before the offer expires. An invalid file is
 * refused with a message and the status does not change (item 22). The file goes to the private bucket under a random name; the player's file name is not stored. The status moves to
 * Proof uploaded in the same batch as the payment row, both conditional on Awaiting payment; the reviewers are alerted after the save.
 * Issue #180: `terms` must be the current TERMS_VERSION (the "I sent it" tick, which accepts the Terms of Service); the first acceptance's time and version are stored in the same
 * batch, with its event. `currency` is the currency the player chose (one they can pay in; the offer currency when left out); the server stores it with the amount at the locked rate.
 */
export async function uploadProof(request: Request, deps: FlowDeps, user: PlayerSession | null): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || !can(user, "player.self")) return json({ error: "Sign in required." }, 401);
    const plan = await playerPlan(deps.database, user.id);
    if (!plan) return json({ error: "No payment is waiting for you." }, 404);
    return await planProofUpload(request, deps, plan, { id: actorIdOf(user), parent: actsAsGuardian(user) });
  } catch { log("payment_proof_unhandled"); return json({ error: "Your proof could not be sent. Try again later." }, 500); }
}

/**
 * The first acceptance of the Terms of Service, kept and logged once (issue #180 proof tick, issue #442 invoice tick, #502 PR B parent tick): the `terms_accepted` event, the
 * time and version, and who (`termsByStatement`), in this order in the caller's batch. Each holds only while `where` (with `binds`) holds and the Terms are still open, so a
 * second acceptance (by the player or the parent) writes nothing.
 */
export const termsAcceptance = (database: D1Database, input: { submissionId: string; actorId: string; at: string; detail: Record<string, unknown>; where: string; binds: unknown[] }) => [
  database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'terms_accepted',?,? WHERE ${input.where} AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND terms_accepted_at IS NULL)`)
    .bind(crypto.randomUUID(), input.submissionId, input.at, input.actorId, JSON.stringify({ version: TERMS_VERSION, ...input.detail }), ...input.binds, input.submissionId),
  database.prepare(`UPDATE payment_plans SET terms_accepted_at = ?, terms_version = ?, updated_at = ? WHERE submission_id = ? AND terms_accepted_at IS NULL AND ${input.where}`)
    .bind(input.at, TERMS_VERSION, input.at, input.submissionId, ...input.binds),
  termsByStatement(database, input.submissionId, input.actorId, input.at, input.where, input.binds),
];

/**
 * Owner decision (11 Dec 2026): who accepted the Terms (`payment_plan_extras.terms_accepted_by`), written in the acceptance's own batch, after its UPDATE: only when that UPDATE
 * set this request's time (`terms_accepted_at = at`) and `where` (the request's own row) holds, so a plan accepted before keeps its first actor.
 */
export const termsByStatement = (database: D1Database, submissionId: string, actorId: string, at: string, where: string, binds: unknown[]) => database.prepare(`INSERT INTO payment_plan_extras(submission_id, terms_accepted_by)
  SELECT ?, ? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND terms_accepted_at = ?) AND ${where}
  ON CONFLICT(submission_id) DO UPDATE SET terms_accepted_by = excluded.terms_accepted_by WHERE payment_plan_extras.terms_accepted_by IS NULL`).bind(submissionId, actorId, submissionId, at, ...binds);

/** Owner decision (11 Dec 2026): the player's notice when their linked parent sent the proof (and with it accepted the Terms or picked the second payment date). */
export const PARENT_PROOF_NOTICE_TITLE = "Your parent sent your proof of payment";
/** QA F1: the player's notice when their linked parent agreed to the Terms of Service on its own (a payment matched before any proof). */
export function parentProofNotice(input: { termsAccepted: boolean; pickedOn: string | null }): string {
  const parts = ["The team will check it with the bank."];
  if (input.termsAccepted) parts.push("Your parent accepted the Terms of Service for you.");
  if (input.pickedOn) parts.push(`Your parent picked ${playerDate(input.pickedOn)} for your second payment.`);
  return parts.join(" ");
}
const PAY_PATH = "/player/home?step=onboarding";

/**
 * Issue #502 (PR B), issue #605: who sends a proof. The player, or a linked guardian acting for the player (the Player Portal's `uploadProof` checks the session and the link through the
 * portal boundary before this runs). A guardian sends only the first payment's proof in Awaiting payment: never a top-up or a later instalment.
 */
export type ProofActor = { id: string; parent: boolean };

/** The proof upload of one plan, after the caller's gate. Every event it writes names `actor.id`; a parent's carry `by: "parent"`. */
export async function planProofUpload(request: Request, deps: FlowDeps, plan: PlanRow, actor: ProofActor): Promise<Response> {
  try {
    const user = { id: actor.id }, by = actor.parent ? { by: "parent" } : {};
    const nowMs = (deps.now ?? Date.now)();
    // Phase 3 (item 9): at Funds received a split takes its second proof here; the status stays and the offer expiry does not apply (the second payment stays payable).
    const second = plan.status === "funds_received" ? await secondPayment(deps.database, plan) : null, seq = second ? second.seq : 1;
    // Review round 4, item 4: in Proof uploaded a short first payment takes the proof of the rest (the status stays; the offer expiry does not apply, part is paid).
    let topUp = false, firstRecorded = 0;
    if (plan.status === "proof_uploaded" || plan.status === "awaiting_payment") {
      const { results: parts } = await deps.database.prepare("SELECT seq, amount_minor, rejected_at, reject_reason, uploaded_at, recorded_at FROM plan_payments WHERE submission_id = ? AND seq = 1").bind(plan.submission_id).all<PaymentPart>();
      topUp = plan.status === "proof_uploaded" && firstShort(parts, dueOf(plan, 1));
      firstRecorded = recordedMinor(parts, 1);
    }
    if (second ? !second.canUpload : plan.status !== "awaiting_payment" && !topUp) return json({ error: "A proof of payment cannot be sent now." }, 409);
    if (!second && !topUp && deadlinePassed(plan, deps.zone, nowMs)) return json({ error: "Offer expired. Contact your closer." }, 409);
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("multipart/form-data")) return json({ error: "Attach your proof of payment." }, 400);
    const length = Number(request.headers.get("content-length"));
    if (request.headers.get("content-length") && Number.isFinite(length) && length > MAX_UPLOAD_BYTES) return json({ error: RECEIPT_MESSAGES.tooLarge, fields: { proof: RECEIPT_MESSAGES.tooLarge } }, 413);
    const bytes = await readCapped(request, MAX_UPLOAD_BYTES);
    if (!bytes) return json({ error: RECEIPT_MESSAGES.tooLarge, fields: { proof: RECEIPT_MESSAGES.tooLarge } }, 413);
    let form: FormData;
    try { form = await new Response(bytes, { headers: { "content-type": contentType } }).formData(); } catch { return json({ error: "Attach your proof of payment." }, 400); }
    const keys = [...form.keys()];
    if (keys.some(key => !PROOF_PARTS.has(key)) || new Set(keys).size !== keys.length) return json({ error: "Attach your proof of payment." }, 400);
    // Issue #178: "I paid in full" on a 2-payment split, first proof only (not a top-up, not the second payment, not after a card switch).
    const payInFullField = form.get("payInFull");
    if (payInFullField !== null && payInFullField !== "1") return json({ error: "Attach your proof of payment." }, 400);
    const payInFull = payInFullField === "1";
    if (payInFull && (second || topUp || plan.payment_option !== "split" || plan.paid_in_full_card === 1 || plan.paid_in_full_at || !plan.split_first_minor || !plan.split_second_minor || scheduleOf(plan)))
      return json({ error: "Paying in full cannot be chosen now." }, 409);
    // Issue #186: the second payment date, picked with the first proof on a plain Split that needs it (not when paying in full). Checked again here, in the offer zone's today.
    const dueField = form.get("secondDueOn");
    if (dueField !== null && typeof dueField !== "string") return json({ error: "Attach your proof of payment." }, 400);
    const picking = !second && !topUp && !payInFull && pickApplies(plan), pickedOn = typeof dueField === "string" ? dueField.trim() : "";
    if (dueField !== null && !picking) return json({ error: "A second payment date cannot be chosen now." }, 409);
    if (picking && !pickedOn) return json({ error: PICK_REQUIRED, fields: { secondDueOn: PICK_REQUIRED } }, 400);
    if (picking && !pickOk(pickedOn, offerToday(plan, deps.zone, nowMs))) return json({ error: PICK_RANGE, fields: { secondDueOn: PICK_RANGE } }, 400);
    const entry = form.get("proof"), file = entry !== null && typeof entry !== "string" ? entry : undefined;
    if (!file) return json({ error: "Attach your proof of payment.", fields: { proof: "Attach your proof of payment." } }, 400);
    if (form.get("terms") !== TERMS_VERSION) return json({ error: SENT_TICK_REQUIRED, fields: { terms: SENT_TICK_REQUIRED } }, 400);
    // The declared currency and amount: the amount due now (the rest, after a short part) at the rate locked on the offer, worked out here, never taken from the browser.
    const settings = await readPaymentSettings(deps.database), rates = lockedRatesOf(plan), payable = payableCurrencies(settings.banks, rates) as string[];
    const sentCurrency = form.get("currency");
    const currency = typeof sentCurrency === "string" && sentCurrency ? sentCurrency : offerCurrencyOf(plan.settlement_currency, settings.banks, rates);
    if (typeof sentCurrency === "string" && sentCurrency && !payable.includes(sentCurrency)) return json({ error: "Choose a currency from your payment screen.", fields: { currency: "Choose a currency from your payment screen." } }, 400);
    // Issue #178: "I paid in full" declares the full price (first proof, nothing recorded yet). Issue #174: the Price Book's full price (`fullPriceMinor`), not the split total.
    const dueNow = second ? Math.max(second.amountMinor - second.recordedMinor, 0) : payInFull ? fullPriceMinor(plan) : Math.max(dueOf(plan, 1) - firstRecorded, 0);
    const declaredMinor = quoteMinor(dueNow, currency, rates, fixedQuotesOf(plan)) ?? dueNow, declared = currency === "EUR" || rates[currency as BankCurrency] ? currency : "EUR";
    const checked = await checkReceiptFile(file);
    if (!checked.ok) return json({ error: checked.message, fields: { proof: checked.message } }, checked.status);
    if (!deps.files) { log("payment_proof_files_unconfigured"); return json({ error: "Proofs cannot be uploaded right now. Try again later." }, 503); }
    const type = RECEIPT_TYPES.find(item => item.kind === checked.kind)!, key = `plans/${plan.submission_id}/${crypto.randomUUID().replaceAll("-", "")}.${type.ext}`;
    try { await deps.files.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: type.mime } }); } catch { log("payment_proof_storage_failed"); return json({ error: "Your proof could not be sent. Try again later." }, 500); }
    const at = iso(nowMs), paymentId = (deps.newId ?? (() => crypto.randomUUID()))(), next = second ? "funds_received" : topUp ? "proof_uploaded" : nextPlanStatus(plan.status, "upload_first_proof")!;
    const db = deps.database, went = "EXISTS (SELECT 1 FROM plan_payments WHERE id = ?)";
    const proofDetail = (more: Record<string, unknown>) => JSON.stringify({ seq, type: type.mime, size: file.size, ...more, currency: declared, amount: moneyMinor(declaredMinor, declared), terms: TERMS_VERSION, ...by });
    // Issue #180: the tick accepts the Terms of Service. The first acceptance is kept (time and version) and logged once; every proof's event carries the version ticked.
    const termsStatements = termsAcceptance(db, { submissionId: plan.submission_id, actorId: user.id, at, detail: { via: "proof_tick", ...by }, where: went, binds: [paymentId] });
    const insertProof = (seqValue: number, where: string, binds: unknown[]) => db.prepare(`INSERT INTO plan_payments(id, submission_id, seq, file_key, file_type, file_size, uploaded_at, created_at, declared_currency, declared_amount_minor, uploaded_by)
      SELECT ?,?,${seqValue},?,?,?,?,?,?,?,? WHERE ${where}`).bind(paymentId, plan.submission_id, key, type.mime, file.size, at, at, declared, declaredMinor, actor.id, ...binds);
    let done = false;
    if (topUp) {
      try {
        // Conditional on what was read: Proof uploaded, no proof waiting, the recorded total still short.
        const results = await db.batch([
          insertProof(1, `EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'proof_uploaded' AND flow_version = 2)
            AND NOT EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND seq = 1 AND rejected_at IS NULL AND recorded_at IS NULL)
            AND ${recordedSql(1)} > 0 AND ${recordedSql(1)} < ?`, [plan.submission_id, plan.submission_id, plan.submission_id, plan.submission_id, dueOf(plan, 1)]),
          db.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE ${went}`)
            .bind(crypto.randomUUID(), plan.submission_id, at, "proof_uploaded", user.id, proofDetail({ rest: true }), paymentId),
          ...termsStatements,
        ]);
        done = results[0].meta.changes === 1;
      } catch { log("payment_proof_database_failed"); }
    } else if (second) {
      try {
        const results = await db.batch([
          insertProof(seq, `EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'funds_received' AND flow_version = 2)
            AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND next_seq = ${seq})
            AND NOT EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND seq = ${seq} AND rejected_at IS NULL AND recorded_at IS NULL)
            AND ${recordedSql(seq)} < (SELECT ${nextDueSql("payment_plans")} FROM payment_plans WHERE submission_id = ?)`, [plan.submission_id, plan.submission_id, plan.submission_id, plan.submission_id, plan.submission_id]),
          db.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE ${went}`)
            .bind(crypto.randomUUID(), plan.submission_id, at, "proof_uploaded", user.id, proofDetail({}), paymentId),
          ...termsStatements,
        ]);
        done = results[0].meta.changes === 1;
      } catch { log("payment_proof_database_failed"); }
    } else try {
      const saved = payInFull ? JSON.stringify({ firstMinor: plan.split_first_minor, secondMinor: plan.split_second_minor, dueDate: plan.split_due_date }) : null;
      const results = await db.batch([
        // Issue #226: and only at the package and price this upload read, so a proof sent while the plan is upgraded is refused instead of declaring the old amount.
        insertProof(1, `EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'awaiting_payment' AND flow_version = 2)
          AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND package = ? AND bt_price_minor = ?)
          ${payInFull ? "AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND payment_option = 'split' AND schedule_json IS NULL AND paid_in_full_card = 0 AND paid_in_full_at IS NULL)" : ""}`, [plan.submission_id, plan.submission_id, plan.package, plan.bt_price_minor, ...(payInFull ? [plan.submission_id] : [])]),
        db.prepare(`UPDATE onboarding_submissions SET status = ?, version = version + 1, updated_at = ? WHERE id = ? AND status = 'awaiting_payment' AND flow_version = 2 AND ${went}`)
          .bind(next, at, plan.submission_id, paymentId),
        // Evidence only when this upload went in (item 4 of the review).
        db.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE ${went}`)
          .bind(crypto.randomUUID(), plan.submission_id, at, "proof_uploaded", user.id, proofDetail(payInFull ? { payInFull: true } : {}), paymentId),
        ...termsStatements,
        // Issue #178: "I paid in full": the proof is against the full-price quote; the split is kept and comes back when this proof is rejected (or voided) with nothing recorded.
        ...(payInFull ? [db.prepare(`UPDATE payment_plans SET paid_in_full_at = ?, split_saved_json = ?, updated_at = ? WHERE submission_id = ? AND paid_in_full_at IS NULL AND ${went}`)
          .bind(at, saved, at, plan.submission_id, paymentId)] : []),
        // Issue #186: the picked date is stored with the proof (a rejected proof keeps it) and logged as `instalment_due_set` (the seam for #187).
        ...(picking ? [
          db.prepare(`UPDATE payment_plans SET split_due_date = ?, updated_at = ? WHERE submission_id = ? AND schedule_json IS NULL AND ${went}
              AND EXISTS (SELECT 1 FROM payment_plan_extras WHERE submission_id = payment_plans.submission_id AND second_due_pick_required = 1)`).bind(pickedOn, at, plan.submission_id, paymentId),
          db.prepare(`UPDATE payment_plan_extras SET second_due_picked_at = ?, second_due_picked_by = ? WHERE submission_id = ? AND second_due_pick_required = 1 AND ${went}`).bind(at, actor.id, plan.submission_id, paymentId),
          db.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE ${went}`)
            .bind(crypto.randomUUID(), plan.submission_id, at, "instalment_due_set", user.id, JSON.stringify({ seq: 2, of: 2, amount: euro(plan.split_second_minor!), dueOn: pickedOn, source: actor.parent ? "parent_pick" : "player_pick" }), paymentId),
        ] : []),
      ]);
      done = results[0].meta.changes === 1 && results[1].meta.changes === 1;
    } catch { log("payment_proof_database_failed"); }
    if (!done) { await deps.files.delete(key).catch(() => log("payment_proof_cleanup_failed")); return json({ error: "A proof of payment cannot be sent now." }, 409); }
    const saved = (await loadPlan(deps.database, plan.submission_id))!;
    await later(deps, alertReviewers(deps, saved, "proof", undefined, seq));
    // Owner decision (11 Dec 2026): what a parent did on the child's plan is told to the player, in the words the reviewers' proof alert uses, with the terms and the date when the parent did those.
    if (actor.parent && saved.player_account_id) await deps.database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), saved.player_account_id, "payment_parent_proof", PARENT_PROOF_NOTICE_TITLE,
        parentProofNotice({ termsAccepted: saved.terms_accepted_by === actor.id, pickedOn: picking && saved.second_due_picked_by === actor.id ? pickedOn : null }), PAY_PATH, at)
      .run().catch(() => log("payment_notice_failed"));
    return json({ ok: true, status: next, ...(second ? { seq } : {}), playerText: second ? (second.of > 2 ? `Instalment ${seq} sent, we're verifying` : "Second payment sent, we're verifying") : PLAYER_STATUS_TEXT[next] });
  } catch { log("payment_proof_unhandled"); return json({ error: "Your proof could not be sent. Try again later." }, 500); }
}

/* ---------- Reviewer: the plan at /approvals/[id] ---------- */

export type PlanPayment = { id: string; seq: number; fileType: string | null; fileSize: number | null; uploadedAt: string | null; checkedAt: string | null; rejectedAt: string | null; rejectReason: string | null;
  /** Issue #690: `channel` is where a bank transfer landed ("Airwallex", "Revolut"), null until it is recorded or for a card. */
  method: string | null; methodLabel: string; channel: string | null; amount: string | null; amountMinor: number | null; receivedOn: string | null; shopifyOrder: string | null; recordedAt: string | null;
  /** Review round 2, item 2: a recorded part voided by a funds reviewer (it no longer counts), with the reason. */
  voidedAt: string | null; voidReason: string | null;
  /**
   * Issue #180: what the player ticked they sent with the proof (currency and amount at the locked rate). Issue #176: `received` is the amount in the currency received (for the
   * invoice and, issue #180, the transfer as recorded in its own currency), when it is not euros; `receivedCurrency` is that currency; `paidRate` the locked rate its euro value
   * was worked out at (EUR per unit), null when staff entered both amounts.
   */
  declaredCurrency: string | null; declared: string | null; receivedCurrency: string | null; received: string | null; paidRate: string | null;
  /** Issue #594: the shortfall written off (accepted within the tolerance), so it can be booked in Zoho. */
  writtenOff: string | null;
  /** Issue #502 (PR B): who sent the proof. "parent" when the child's linked parent uploaded it on /parent; "player" otherwise (and for rows from before `uploaded_by`). */
  sentBy: ProofSender };
/** Issue #502 (PR B): the sender of a proof, from `plan_payments.uploaded_by`'s account role. */
export type ProofSender = "player" | "parent";
const isParentRole = (role: string | null | undefined) => !!role && can({ role }, "parent.self");
export const proofSender = (role: string | null | undefined): ProofSender => isParentRole(role) ? "parent" : "player";
/** Issue #502 (PR B), issue #605: an evidence line's actor as staff read it. A parent is "<Parent Name> (Guardian)"; a system event (no actor) is null. */
export const eventActor = (name: string | null | undefined, role: string | null | undefined): string | null => isParentRole(role) ? guardianActorLabel(name) : name || null;
export type PlanReview = {
  id: string; status: string; statusLabel: string; playerName: string; playerEmail: string; reference: string;
  package: string; windows: string; paymentOption: string; price: string; standardPrice: string; saving: string; priceLine: string;
  /** Issue #174: the Price Book list the price came from (null before the Price Book) and whether the closer overrode it. */ priceList: string | null; priceOverride: boolean;
  /** Issue #337, PR D: the Price Book row of the plan (the plan change form starts from it), null before the Price Book. */ priceRowId: string | null;
  split: { first: string; second: string; dueText: string; custom: boolean; approvedAt: string | null; declinedAt: string | null; declineReason: string | null;
    schedule: { seq: number; amount: string; dueOn: string }[]; nextSeq: number } | null;
  offerExpiresOn: string; country: string; settlementCurrency: string; fxCurrency: string | null; fxRate: string | null;
  /** Issue #152: a timed offer's deadline ("…, 18:00 Europe/London") and its local time and zone; null on a date-only plan. */
  offerDeadlineText: string | null; offerExpiresTime: string | null; offerZone: string | null;
  payer: { name: string; email: string; whatsapp: string; separate: boolean };
  activatedAt: string | null; termsAcceptedAt: string | null; termsVersion: string | null; fundsReceivedAt: string | null;
  /** Owner decision (11 Dec 2026): who accepted the Terms and who picked the second payment date, as staff read it ("Gina Guardian (Guardian)", or the player's name); null when unknown or not done. */
  termsAcceptedBy: string | null; duePickedBy: string | null;
  payments: PlanPayment[]; amountDue: string; amountStillDue: string | null; canFundsReceived: boolean;
  /**
   * Issue #344: the recorded first payment is within the tolerance but not exact ("Accept as paid in full"); whether the viewer is the funds approver; the tolerance; what is still
   * due per payment in EUR minor units (the record forms compare the amount typed with it); the payment tasks of this plan; whether the approver can adjust the amount due now.
   */
  acceptAsPaid: boolean;
  /** Issue #452: the first payment has Revolut money in another currency waiting for its EUR amount (an open Revolut convert task): Funds received waits for it. */
  revolutPending?: boolean;
  approver: boolean; toleranceMinor: number; tolerance: string; remaining: { seq: 1 | 2; eurMinor: number; toleranceMinor: number }[]; tasks: PaymentTaskView[]; canAdjustDue: boolean;
  /** Issue #506: the GHL writes of this plan's payments that failed for good (funds reviewers only), each with Retry GHL update. */ ghlFailed: FailedGhlWrite[];
  /** QA F1: while the approver can adjust, the agreed first payment and how far from it the amount due may go in total (`agreedFirstDue`, the effective tolerance). */
  adjustDue: { agreed: string; tolerance: string } | null;
  /** Issue #502 (PR B): `actor` is who did it as staff read it ("Gina Guardian (Guardian)" for a parent), null for a system event. */
  events: { at: string; kind: string; detail: Record<string, unknown>; actor?: string | null }[];
  /** Issue #188: the player-facing emails that were skipped or failed and not sent since (derived from `events`), oldest first. */
  emailAlerts: EmailAlert[];
  /** Issue #355: why the player's GHL contact is not linked (or was linked without the phone), from `events`; null when nothing is wrong. */
  contactNotice: ContactLinkNotice | null;
  reviewer: boolean;
  /** Plan 2: the newest card request (open or closed), null when none. */
  card: CardRequestView | null;
  paidInFullCard: boolean;
  /**
   * Issue #180: the rates locked on the offer (units per 1 EUR) and when; the quote of the amount due now per currency, for each payment (the Record payment form compares the
   * amount typed with it); the card links staff issued (newest first) and whether one can be issued now, at the full price (`standardPrice`, issue #596: no card fee).
   */
  /** Issue #257: `fixed` marks a currency locked at a fixed price (its rate is the one the fixed full price implies). */
  lockedRates: { currency: string; rate: string; fixed?: boolean }[]; ratesLockedAt: string | null;
  /** Issue #175: where the locked rates came from ("airwallex", "test" or "settings"); null on an offer without a lock. */
  ratesSource: string | null;
  quotes: { seq: 1 | 2; currency: string; amountMinor: number; text: string }[];
  cardLinks: CardLinkView[]; canIssueCardLink: boolean;
  /** Issue #178: the player sent the first proof of a split against the full-price quote ("I paid in full"). */
  paidInFull: boolean;
  /** Phase 3: the second split payment once the first funds are in (null otherwise), with the overdue flag (item 10). */
  second: { amount: string; dueOn: string | null; recorded: boolean; stillDue: string | null; overdueAt: string | null; overdueClearedAt: string | null; /** Issue #174 */ seq: number; title: string;
    /** Issue #758: a split (not a Custom plan), which alone takes Set date and the reminders switch; its reminders are off. */ split: boolean; followsVideo: boolean; remindersOff: boolean;
    /** Issue #762: when the player chose to pay the instalment now payable early, or null. */ paidEarlyChosenAt: string | null } | null;
  /** Phase 3 (item 6): the closer or an admin can set a new expiry date while the offer is unpaid. */
  canSetExpiry: boolean;
  /** Issue #656: the offer's deadline has passed while it is unpaid (the player cannot pay or upload a proof). The one fact the review's next action needs to ask for a new expiry date. */
  offerExpired: boolean;
  /** Issue #185: the player's reopen request and the reopen the job made on it (null when none). */
  reopenRequestedAt: string | null; reopenedAt: string | null;
  /**
   * Issue #186: the second payment is overdue (from the day after its due date until recorded in full; the 4-day flag is `second.overdueAt`), when the plan became fully paid, and the
   * latest "Need a different date?" request; `canActDueDate`: a funds reviewer can approve or decline it (open).
   */
  secondOverdue: boolean; clubOutreachStartedAt: string | null; dueDateRequest: DueDateRequestView | null; canActDueDate: boolean;
  /** Issue #276: a paid player not live after the onboard-by date (`offer_expires_on`): requests are locked until onboarding is complete. */
  onboardingOverdue: boolean;
  /** Review round 4, items 5 and 6: the retry jobs gave up (null otherwise); a funds reviewer can retry. */
  activationFailedAt: string | null; welcomeFailedAt: string | null; welcomeSentAt: string | null;
  /** Issue #359: the letter is held because an amount is missing (the alert's words), or null. Shown until the setup is done. */
  letterPriceMissing: string | null;
  /** Issue #225: the letter number (null before the first letter) and whether the letter PDF is stored (staff open it at /api/approvals/[id]/letter). */
  letterRef: string | null; letterStored: boolean;
  /** The player's CV and newest video statuses (null without a GHL contact), for the player progress stepper. */
  cvStatus: CvStoredStatus | null; /** Issue #654: in For Revision, who asked for the change. */ cvRevisionBy?: CvActor; videoStatus: VideoStatus | null;
  /** Issue #176: the invoices of the confirmed receipts, the invoice details the player sent, the VAT state and decision, and the default currency for a new record. */
  invoices: InvoiceView[]; invoiceDetails: InvoiceDetailsView | null; vat: VatView; paymentCurrency: string;
  /** Issue #686: the closer's Billing details (null when none were given), and whether this viewer may change them now (until the payer sends the invoice details). */
  billing: BillingDetails | null; canEditBilling: boolean;
  /**
   * Plan 0109, Gap 4 (J6): the logins, never a link. `canSend` (admins, funds reviewers included) shows "Resend login link" while an account is `invited` and the registration is not on
   * hold, and "Invite parent" when the registration has a guardian email and no parent is linked. `flag`: why a parent setup was refused, for the admin.
   */
  /**
   * Issue #198: the goal, target regions and struggles (labels; "Other: …" for the player's words). Null on a plan from before the fields. Staff only. Issue #200: with the letter
   * opening and the review flag; `canClearReview` (admins) shows "Mark as reviewed".
   */
  goals: GoalsReview | null; canClearReview: boolean;
  /** Issue #223: the Pathway section the closer saved (null on a plan from before it). */
  pathway: PathwayView | null;
  /**
   * Issue #307: the Welcome Pack sends of this registration (attached or missing), whether one went without the pack (`missing`, the warning), whether no version is uploaded at
   * all (`noVersion`), and whether this viewer may resend (`canResend`: `welcomePack.manage`, after Funds received; `parent`: a parent is linked).
   */
  welcomePack: { sends: PackSendView[]; missing: boolean; noVersion: boolean; canResend: boolean; parent: boolean };
  login: {
    canSend: boolean;
    player: { status: string | null; canResend: boolean };
    /**
     * Null without a guardian email, a linked parent or an admin who can invite. `email`: the linked parent's login, else the guardian answer, else null. Issue #270: `canInvite` no
     * longer needs a guardian answer (staff enter the email); `canRemove` removes the link (the parent loses access at their next request).
     */
    parent: { email: string | null; status: string | null; linked: boolean; canResend: boolean; canInvite: boolean; canRemove: boolean; flag: string | null } | null;
  };
};
export type CardLinkView = { id: string; open: boolean; invoiceUrl: string; price: string; reason: string; issuedBy: string; issuedAt: string; cancelledAt: string | null; closedAt: string | null };
export type CardRequestView = {
  id: string; open: boolean; reason: string; reasonLabel: string; otherText: string | null; tickTerms: boolean; tickCardholder: boolean; requestedAt: string;
  action: string | null; actedAt: string | null; firstActionAt: string | null; declineReason: string | null; invoiceUrl: string | null; invoiceSentAt: string | null; invoiceCancelledAt: string | null; closedAt: string | null;
};
type CardRow = { id: string; reason: string; other_text: string | null; tick_terms: number; tick_cardholder: number; requested_at: string; action: string | null; acted_at: string | null; first_action_at: string | null;
  decline_reason: string | null; invoice_url: string | null; invoice_sent_at: string | null; invoice_cancelled_at: string | null; closed_at: string | null };
const cardView = (row: CardRow): CardRequestView => ({
  id: row.id, open: row.closed_at === null, reason: row.reason, reasonLabel: cardReasonLabel(row.reason), otherText: row.other_text, tickTerms: row.tick_terms === 1, tickCardholder: row.tick_cardholder === 1,
  requestedAt: row.requested_at, action: row.action, actedAt: row.acted_at, firstActionAt: row.first_action_at, declineReason: row.decline_reason, invoiceUrl: row.invoice_url,
  invoiceSentAt: row.invoice_sent_at, invoiceCancelledAt: row.invoice_cancelled_at, closedAt: row.closed_at,
});
const openCard = (database: D1Database, id: string) => database.prepare("SELECT * FROM card_requests WHERE submission_id = ? AND closed_at IS NULL").bind(id).first<CardRow>();

/**
 * The review for a funds reviewer, or a read-only one for other admins and the closer who sent it (owner set). Null when not a new-flow record (or not the closer's own).
 * Pages and routes build it with `staffReview`, which reads the viewer's flags and the business clock.
 */
export async function planReview(database: D1Database, id: string, viewer: { id: string; reviewer: boolean; owner?: string; admin?: boolean; welcomePack?: boolean; /** Issue #344: the funds approver. */ approver: boolean;
  /** Issue #686: may change the closer's Billing details (`plans.change`, active; the scope is `owner`). */ billing?: boolean }, clock: BusinessClock): Promise<PlanReview | null> {
  if (!ID.test(id)) return null;
  const plan = await loadPlan(database, id);
  if (!plan || (viewer.owner && plan.submitted_by_user_id !== viewer.owner)) return null;
  const [{ results: payments }, { results: events }, card, flags, second, assets, invoicing, { results: links }, settings] = await Promise.all([
    database.prepare("SELECT p.*, a.role AS uploader_role FROM plan_payments p LEFT JOIN account a ON a.id = p.uploaded_by WHERE p.submission_id = ? ORDER BY p.seq, p.created_at").bind(id).all<{ uploader_role: string | null; id: string; seq: number; file_type: string | null; file_size: number | null; uploaded_at: string | null; checked_at: string | null;
      rejected_at: string | null; reject_reason: string | null; method: string | null; amount_minor: number | null; received_on: string | null; shopify_order: string | null; recorded_at: string | null;
      voided_at: string | null; void_reason: string | null; currency: string | null; received_minor: number | null; paid_rate: string | null; declared_currency: string | null; declared_amount_minor: number | null; received_in?: string | null; written_off_minor: number | null }>(),
    database.prepare(`SELECT e.at, e.kind, e.detail_json, a.name AS actor_name, a.role AS actor_role FROM plan_events e LEFT JOIN account a ON a.id = e.actor_user_id
      WHERE e.submission_id = ? AND e.kind NOT IN ${INTERNAL_EVENTS_SQL} AND ${footageEventOpenSql("e")} ORDER BY e.at, e.rowid`).bind(id).all<{ at: string; kind: string; detail_json: string; actor_name: string | null; actor_role: string | null }>(),
    database.prepare("SELECT * FROM card_requests WHERE submission_id = ? ORDER BY requested_at DESC, rowid DESC LIMIT 1").bind(id).first<CardRow>(),
    database.prepare("SELECT overdue_flag_at, overdue_cleared_at FROM payment_plans WHERE submission_id = ?").bind(id).first<{ overdue_flag_at: string | null; overdue_cleared_at: string | null }>(),
    secondPayment(database, plan),
    database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(id).first<{ ghl_contact_id: string | null }>().then(row => journeyAssets(database, row?.ghl_contact_id ?? null)),
    invoiceViews(database, id),
    database.prepare("SELECT l.*, COALESCE(a.name, a.email, l.issued_by) AS issuer FROM card_links l LEFT JOIN account a ON a.id = l.issued_by WHERE l.submission_id = ? ORDER BY l.issued_at DESC, l.rowid DESC").bind(id).all<CardLinkRow & { issuer: string }>(),
    readPaymentSettings(database),
  ]);
  const dueDateRequest = dueRequestView(await latestDueRequest(database, id));
  // Issue #344: the funds approver's buttons (approver-only actions are checked again on the server).
  const approver = viewer.reviewer && viewer.approver;
  const onboarding = await onboardStateForSubmission(database, id, clock.zone, clock.nowMs).catch(() => { log("onboard_state_failed"); return null; });
  const login = await loginView(database, plan, viewer.admin ?? viewer.reviewer, events);
  const goals = await loadGoalsView(database, id), pathway = await loadPathwayView(database, id);
  const [sends, packVersion] = await Promise.all([packSends(database, id), currentPackVersion(database)]);
  const welcomePack = { sends, missing: (["player", "parent"] as const).some(who => sends.some(row => row.recipient === who && row.status === "missing") && !sends.some(row => row.recipient === who && row.status === "attached")), noVersion: !packVersion,
    canResend: !!viewer.welcomePack && !!plan.funds_received_at, parent: !!plan.parent_account_id };
  const logged = events.map(row => { let detail: Record<string, unknown> = {}; try { detail = JSON.parse(row.detail_json) as Record<string, unknown>; } catch { /* kept empty */ } return { at: row.at, kind: row.kind, detail, actor: eventActor(row.actor_name, row.actor_role) }; });
  const due = dueOf(plan, 1);
  const canAdjustDue = approver && plan.status === "awaiting_payment" && !payments.some(row => !row.rejected_at) && !plan.funds_received_at && plan.paid_in_full_card !== 1 && !plan.paid_in_full_at;
  // Review round 2, item 9: in Card link sent only card parts count toward the first payment.
  const recordedFirst = payments.filter(row => row.seq === 1 && !row.rejected_at && row.recorded_at && (plan.status !== "card_link_sent" || row.method === "card")), cardPaid = recordedFirst.some(row => row.method === "card" && !!row.shopify_order);
  // Issue #594 (spec 4.3): the first payment as the tolerance decision counts it (money in another currency at the locked rate).
  const judged = judgedMinor(recordedFirst, 1, plan);
  const revolutPending = !plan.funds_received_at && await revolutConvertOpen(database, id, 1).catch(() => false);
  // Issue #180: the quote of what is still due now, in each currency the player can pay in, at the locked rate (the staff form flags a transfer below it).
  const rates = lockedRatesOf(plan), fixed = fixedQuotesOf(plan), payable = payableCurrencies(settings.banks, rates), lockedJson = (() => { try { return plan.fx_rates_json ? JSON.parse(plan.fx_rates_json) as { takenAt?: string; source?: string } : null; } catch { return null; } })();
  const quotesFor = (seq: 1 | 2, eurMinor: number) => (payable.length ? payable : ["EUR" as const]).map(currency => { const amountMinor = quoteMinor(eurMinor, currency, rates, fixed) ?? eurMinor; return { seq, currency, amountMinor, text: moneyMinor(amountMinor, currency) }; });
  const secondLeft = second ? Math.max(second.amountMinor - second.recordedMinor, 0) : 0;
  const quotes = [...quotesFor(1, Math.max(due - judged, 0)), ...(second ? quotesFor(2, secondLeft) : [])];
  const nothingPaid = !payments.some(row => !row.rejected_at), openLink = links.find(link => !link.closed_at);
  const split = plan.payment_option === "split" && plan.split_first_minor && plan.split_second_minor ? {
    first: euro(plan.split_first_minor), second: euro(plan.split_second_minor), custom: plan.split_custom === 1,
    dueText: scheduleOf(plan) ? scheduleText(scheduleOf(plan)!.slice(1)) : secondDueText({ splitSecondMinor: plan.split_second_minor, ...dueInput(plan) }),
    /** Issue #174: a Custom plan's instalments, and the one now payable once the first funds are in. */
    schedule: (scheduleOf(plan) ?? []).map((item, index) => ({ seq: index + 1, amount: euro(item.amountMinor), dueOn: item.dueOn })), nextSeq: plan.next_seq,
    approvedAt: plan.split_approved_at, declinedAt: plan.split_declined_at, declineReason: plan.split_decline_reason,
  } : null;
  const letterRef = await database.prepare("SELECT year, seq FROM letter_refs WHERE submission_id = ?").bind(id).first<{ year: number; seq: number }>().catch(() => null);
  return {
    letterRef: letterRef ? versionedLetterName(letterRefText(letterRef.year, letterRef.seq), await currentLetterVersion(database, id)) : null, letterStored: await hasStoredLetter(database, id),
    id, status: plan.status, statusLabel: isPlanStatus(plan.status) ? PLAN_STATUS_LABEL[plan.status] : plan.status === "rejected" ? "On hold" : plan.status, playerName: nameOf(plan), playerEmail: plan.player_email, reference: plan.reference,
    package: packageLabel(plan.package), windows: plan.windows, paymentOption: plan.payment_option, price: euro(plan.bt_price_minor),
    // Issue #596: "Full price" is what a card payment charges too: the same price as a bank transfer, no card fee.
    standardPrice: euro(fullPriceMinor(plan)), saving: euro(plan.saving_minor),
    priceLine: priceLine(letterPlan(plan)), priceList: plan.price_list_name, priceOverride: plan.price_override === 1, priceRowId: plan.price_row_id, split, offerExpiresOn: plan.offer_expires_on, offerDeadlineText: timedDeadlineText(plan), offerExpiresTime: plan.offer_expires_time, offerZone: plan.offer_zone, country: plan.country, settlementCurrency: plan.settlement_currency, fxCurrency: plan.fx_currency, fxRate: plan.fx_rate,
    payer: { name: plan.payer_name, email: plan.payer_email, whatsapp: plan.payer_whatsapp, separate: payerIsSeparate(plan) },
    activatedAt: plan.activated_at, termsAcceptedAt: plan.terms_accepted_at, termsVersion: plan.terms_version, fundsReceivedAt: plan.funds_received_at,
    termsAcceptedBy: logged.find(event => event.kind === "terms_accepted")?.actor ?? null,
    duePickedBy: logged.filter(event => event.kind === "instalment_due_set" && typeof event.detail.source === "string" && event.detail.source.endsWith("_pick")).at(-1)?.actor ?? null,
    payments: payments.map(row => ({ id: row.id, seq: row.seq, fileType: row.file_type, fileSize: row.file_size, uploadedAt: row.uploaded_at, checkedAt: row.checked_at, rejectedAt: row.rejected_at, rejectReason: row.reject_reason,
      method: row.method, methodLabel: `${methodLabel(row.method)}${row.received_in ? ` (${receivedInLabel(row.received_in)})` : ""}`, channel: row.received_in ? receivedInLabel(row.received_in) : null, amount: row.amount_minor ? euro(row.amount_minor) : null, amountMinor: row.amount_minor, receivedOn: row.received_on, shopifyOrder: row.shopify_order, recordedAt: row.recorded_at,
      voidedAt: row.voided_at, voidReason: row.void_reason,
      declaredCurrency: row.declared_currency, declared: row.declared_currency && row.declared_amount_minor !== null ? moneyMinor(row.declared_amount_minor, row.declared_currency) : null, sentBy: proofSender(row.uploader_role),
      receivedCurrency: row.currency && row.currency !== "EUR" && row.received_minor ? row.currency : null,
      received: row.currency && row.currency !== "EUR" && row.received_minor ? moneyMinor(row.received_minor, row.currency) : null, paidRate: row.paid_rate,
      writtenOff: row.written_off_minor && !row.rejected_at ? euro(row.written_off_minor) : null })),
    amountDue: euro(due), amountStillDue: recordedFirst.length && judged < due ? euro(due - judged) : null,
    // Issue #344: within the tolerance short counts as paid in full; the button then reads "Accept as paid in full" (and so does an over payment within it).
    // Issue #452: while Revolut money of the first payment waits for its EUR amount, Funds received waits too (the convert task runs the check on the real figure).
    canFundsReceived: viewer.reviewer && !revolutPending && (plan.status === "proof_uploaded" || (plan.status === "card_link_sent" && cardPaid)) && recordedFirst.length > 0 && toleranceAccepts(judged, due, settings.tolerance),
    acceptAsPaid: !revolutPending && recordedFirst.length > 0 && judged !== due && toleranceAccepts(judged, due, settings.tolerance) && judged - due <= eurTolerance(due, settings.tolerance),
    revolutPending,
    // QA F3: the tolerance shown and used per payment is the effective one (never more than half that payment's amount due).
    approver, toleranceMinor: eurTolerance(due, settings.tolerance), tolerance: euro(eurTolerance(due, settings.tolerance)),
    remaining: [{ seq: 1 as const, eurMinor: Math.max(due - judged, 0), toleranceMinor: eurTolerance(due, settings.tolerance) },
      ...(second ? [{ seq: 2 as const, eurMinor: secondLeft, toleranceMinor: eurTolerance(second.amountMinor, settings.tolerance) }] : [])],
    tasks: viewer.reviewer ? await tasksForPlan(database, id) : [],
    ghlFailed: viewer.reviewer ? await failedGhlWrites(database, id) : [],
    canAdjustDue,
    adjustDue: canAdjustDue ? await agreedFirstDue(database, plan).then(agreed => ({ agreed: euro(agreed), tolerance: euro(eurTolerance(agreed, settings.tolerance)) }), () => null) : null,
    events: logged, emailAlerts: emailAlerts(logged, { player: plan.player_email, payer: plan.payer_email, parent: guardianOf(plan.answers_json)?.email }),
    contactNotice: contactLinkNotice(logged, !!(await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(id).first<{ ghl_contact_id: string | null }>().catch(() => null))?.ghl_contact_id),
    reviewer: viewer.reviewer,
    card: card ? cardView(card) : null, paidInFullCard: plan.paid_in_full_card === 1, paidInFull: !!plan.paid_in_full_at,
    lockedRates: Object.entries(rates).map(([currency, rate]) => ({ currency, rate: rate!, ...(fixed[currency] && Object.keys(fixed[currency]!).length ? { fixed: true } : {}) })), ratesLockedAt: lockedJson?.takenAt ?? plan.fx_fixed_at, ratesSource: typeof lockedJson?.source === "string" ? lockedJson.source : null, quotes,
    cardLinks: links.map(link => ({ id: link.id, open: !link.closed_at, invoiceUrl: link.invoice_url, price: euro(link.price_minor), reason: link.reason, issuedBy: link.issuer, issuedAt: link.issued_at, cancelledAt: link.cancelled_at, closedAt: link.closed_at })),
    // Full payment only, while Awaiting payment with nothing paid or waiting, no open card link and no open card request (issue #180).
    canIssueCardLink: viewer.reviewer && plan.status === "awaiting_payment" && nothingPaid && !openLink && !(card && !card.closed_at), 
    second: second ? { amount: euro(second.amountMinor), dueOn: second.dueOn, recorded: !!second.recordedAt, stillDue: second.recordedMinor > 0 && !second.recordedAt ? euro(second.amountMinor - second.recordedMinor) : null,
      overdueAt: flags?.overdue_flag_at ?? null, overdueClearedAt: flags?.overdue_cleared_at ?? null, seq: second.seq, title: instalmentTitle(second),
      split: !scheduleOf(plan), followsVideo: dueInput(plan).rule === "video", remindersOff: !!plan.second_reminders_off_at, paidEarlyChosenAt: await payEarlyChosenAt(database, plan) } : null,
    canSetExpiry: (PAYMENT_ONLY as readonly string[]).includes(plan.status), offerExpired: offerExpired(plan, clock), reopenRequestedAt: plan.reopen_requested_at, reopenedAt: plan.reopened_at,
    secondOverdue: secondPaymentOverdue({ second: second ? { dueOn: second.dueOn, recorded: !!second.recordedAt } : null }, todayIn(secondZone(plan, plan.offer_zone ?? clock.zone), clock.nowMs)), clubOutreachStartedAt: plan.club_outreach_started_at,
    onboardingOverdue: !!onboarding?.overdue, dueDateRequest, canActDueDate: viewer.reviewer && dueDateRequest?.status === "open" && !!second && !second.recordedAt,
    activationFailedAt: plan.activated_at ? null : plan.activation_failed_at,
    letterPriceMissing: (() => { if (plan.activated_at) return null; const missing = letterPriceProblem(letterPlan(plan)); return missing ? letterPriceAlert(missing) : null; })(), welcomeFailedAt: plan.welcome_sent_at ? null : plan.welcome_failed_at, welcomeSentAt: plan.welcome_sent_at,
    ...assets, login, welcomePack, goals, pathway, canClearReview: (!!viewer.admin || viewer.reviewer) && !!goals?.needsReview, ...invoicing, paymentCurrency: paymentCurrencyOf(plan, plan.status === "card_link_sent" ? "card" : "bank_transfer", settings.banks),
    billing: await database.prepare("SELECT street, city, postcode, country FROM plan_billing WHERE submission_id = ?").bind(id).first<BillingDetails>(),
    canEditBilling: !!viewer.billing && plan.status !== "rejected" && !invoicing.invoiceDetails,
  };
}

/** Issue #671: who a staff page or route builds a review for: the signed-in user (role, hubs, status). */
export type ReviewViewer = PermissionUser & { id: string; status: string; mustChangePassword?: boolean | null };
/**
 * Issue #671: the one way a page or route builds the review it shows: the viewer's funds reviewer and funds approver flags (D1), their scope (a closer sees only their own player) and
 * the business clock (`deps.zone`, `deps.now`). A route that answers with another review would drop the approver's buttons or judge the offer in another time zone.
 */
export async function staffReview(deps: Pick<FlowDeps, "database" | "zone" | "now">, viewer: ReviewViewer, id: string): Promise<PlanReview | null> {
  const reviewer = await canWithSettings(deps.database, viewer, "funds.review"), approver = reviewer && await canWithSettings(deps.database, viewer, "funds.approve");
  const all = can(viewer, "registrations.all"), active = viewer.status === "active";
  return planReview(deps.database, id, { id: viewer.id, reviewer, approver, owner: all ? undefined : viewer.id, admin: all && active, welcomePack: can(viewer, "welcomePack.manage") && active,
    billing: can(viewer, "plans.change") && active && !viewer.mustChangePassword },
    { zone: deps.zone, nowMs: (deps.now ?? Date.now)() });
}

/** The logins part of the review (plan 0109). Reads statuses only; never a link. */
async function loginView(database: D1Database, plan: PlanRow, canSend: boolean, events: readonly { kind: string; detail_json: string }[]): Promise<PlanReview["login"]> {
  const status = (accountId: string | null) => accountId ? database.prepare("SELECT status FROM account WHERE id = ?").bind(accountId).first<{ status: string }>().then(row => row?.status ?? null) : Promise.resolve(null);
  const [playerStatus, parentStatus, parentEmail] = await Promise.all([status(plan.player_account_id), status(plan.parent_account_id),
    plan.parent_account_id ? database.prepare("SELECT email FROM account WHERE id = ?").bind(plan.parent_account_id).first<{ email: string }>().then(row => row?.email ?? null) : Promise.resolve(null)]);
  const open = plan.status !== "rejected", guardian = guardianOf(plan.answers_json);
  const flagged = [...events].reverse().find(event => event.kind === "parent_flagged" || event.kind === "parent_linked" || event.kind === "parent_unlinked");
  let flag: string | null = null;
  if (flagged?.kind === "parent_flagged") { try { const reason = (JSON.parse(flagged.detail_json) as { reason?: string }).reason; flag = reason && reason in PARENT_FLAG_TEXT ? PARENT_FLAG_TEXT[reason as keyof typeof PARENT_FLAG_TEXT] : null; } catch { flag = null; } }
  return {
    canSend,
    player: { status: playerStatus, canResend: canSend && open && playerStatus === "invited" },
    parent: guardian || plan.parent_account_id || (canSend && open && plan.player_account_id) ? {
      email: parentEmail ?? guardian?.email ?? null, status: parentStatus, linked: !!plan.parent_account_id,
      canResend: canSend && open && !!plan.parent_account_id && parentStatus === "invited", canInvite: canSend && open && !plan.parent_account_id && !!plan.player_account_id,
      canRemove: canSend && !!plan.parent_account_id, flag: plan.parent_account_id ? null : flag,
    } : null,
  };
}

/** Plan 2: the open card requests for the Approvals page, oldest first (the 12-hour target), for admins and the closer's own (owner set). */
export type CardQueueRow = { id: string; playerName: string; playerEmail: string; status: string; statusLabel: string; reasonLabel: string; requestedAt: string; action: string | null; firstActionAt: string | null };
export async function cardQueue(database: D1Database, owner?: string): Promise<CardQueueRow[]> {
  const { results } = await database.prepare(`SELECT s.id, s.status, s.player_email, s.answers_json, c.reason, c.requested_at, c.action, c.first_action_at FROM card_requests c JOIN onboarding_submissions s ON s.id = c.submission_id
    WHERE c.closed_at IS NULL AND s.flow_version = 2 ${owner ? "AND s.submitted_by_user_id = ?" : ""} ORDER BY c.requested_at, c.rowid`).bind(...(owner ? [owner] : []))
    .all<{ id: string; status: string; player_email: string; answers_json: string; reason: string; requested_at: string; action: string | null; first_action_at: string | null }>();
  return results.map(row => ({
    id: row.id, playerName: nameOf(row as unknown as PlanRow), playerEmail: row.player_email, status: row.status, statusLabel: isPlanStatus(row.status) ? PLAN_STATUS_LABEL[row.status] : row.status,
    reasonLabel: cardReasonLabel(row.reason), requestedAt: row.requested_at, action: row.action, firstActionAt: row.first_action_at,
  }));
}

export { notHeldSql } from "./held-players";

/** The checks every reviewer route runs: same origin for POST, not cross-site for GET, an active admin who has finished the first password change, and the funds reviewer flag. */
export async function reviewerGate(request: Request, deps: FlowDeps, user: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null) {
  try {
    if (request.method === "POST" || request.method === "PUT") requireSameOrigin(request);
    else if (["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) throw new Error("cross-site");
  } catch { return json({ error: "Forbidden." }, 403); }
  if (!user || user.status !== "active") return json({ error: "Sign in required." }, 401);
  if (user.mustChangePassword || !(await canWithSettings(deps.database, user, "funds.review"))) return json({ error: "Only the Head of Ops or Lore (funds reviewers) can do this." }, 403);
  return null;
}

/**
 * POST /api/approvals/[id]/plan: the funds reviewer's actions (planActionSchema). Each write is conditional on the state it read. Answers the updated review.
 * Funds received needs the first payment recorded in full (item 8: a short transfer is blocked and the amount still due shows); it sends "You're in" and the Welcome Pack after the save.
 */
export async function planAction(request: Request, deps: FlowDeps, user: Parameters<typeof reviewerGate>[2], id: string): Promise<Response> {
  try {
    const denial = await reviewerGate(request, deps, user);
    if (denial) return denial;
    if (!ID.test(id)) return json({ error: "Registration not found." }, 404);
    const parsed = planActionSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) { const key = issue.path.join("."); if (key && !(key in fields)) fields[key] = issue.message; }
      return json({ error: Object.values(fields)[0] ?? "Invalid request.", fields }, 400);
    }
    const plan = await loadPlan(deps.database, id);
    if (!plan) return json({ error: "Registration not found." }, 404);
    const answer = await runPlanAction(deps, user!.id, plan, parsed.data);
    if (!answer.ok) return answer;
    return json({ ...(await answer.json() as Record<string, unknown>), review: await staffReview(deps, user!, id) });
  } catch { log("payment_plan_action_failed"); return json({ error: "The change could not be saved. Try again." }, 500); }
}

/**
 * Issue #344: how an action was asked for when it does not come from the review page. `source` and `depositId`: a payment recorded from an Airwallex deposit (a convert task now,
 * the webhook in PR B), which may be recorded from Awaiting payment with no proof. `override`: the funds approver accepts a short first payment as paid in full (Funds received
 * with no amount check), from the payment task `taskId`, with the reason.
 */
export type PlanActionOptions = { source?: "staff" | "airwallex"; depositId?: string | null; override?: { taskId: string; reason: string } };

/** The actions of `planAction` once the caller is allowed (`actor` is a funds reviewer) and the body parsed. Answers `ok` (with what the action learned), or the refusal. May throw. */
export async function runPlanAction(deps: FlowDeps, actor: string, plan: PlanRow, body: PlanActionBody, options: PlanActionOptions = {}): Promise<Response> {
  try {
    const database = deps.database, id = plan.submission_id, at = iso((deps.now ?? Date.now)());
    const stale = () => json({ error: "This registration changed since you opened it. Reload and try again." }, 409);
    /**
     * Review item 4: an evidence row that is also the claim. It goes in first, only while `where` (the state this page read) holds; every other write of the batch checks for
     * it (`claimed`, bound to its id). Of two clicks at the same time the second finds the state changed, so it writes no event and changes nothing.
     */
    const claimEvent = (eventId: string, kind: string, detail: Record<string, unknown>, where: string, binds: unknown[]) =>
      database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE ${where}`).bind(eventId, id, at, kind, actor, JSON.stringify(detail), ...binds);
    const claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
    /**
     * Review round 6, item 4: the second due date counts from the earliest valid (not voided) recorded part of the first payment once those parts cover it, not only at the
     * Funds received tick; a void that leaves it short clears it again. Runs after the claim (its id is the last bind), before Funds received only.
     */
    const firstFundsStatement = (cardOnly: boolean, eventId: string, tolerance: number) => firstFundsOnStatement(database, plan, { cardOnly, tolerance, at }, eventId);
    const done = () => json({ ok: true });
    /**
     * Issue #178: "I paid in full" is undone when its first payment goes back to nothing (a rejected proof, a voided part): nothing recorded and no proof waiting. The split
     * comes back (the second payment, its date and reminders apply again). Runs after the claim and the payment update.
     */
    const restoreSplit = (eventId: string) => database.prepare(`UPDATE payment_plans SET paid_in_full_at = NULL, split_saved_json = NULL, updated_at = ? WHERE submission_id = ? AND paid_in_full_at IS NOT NULL
        AND funds_received_at IS NULL AND ${recordedSql(1)} = 0 AND NOT EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND seq = 1 AND rejected_at IS NULL AND recorded_at IS NULL) AND ${claimed}`)
      .bind(at, id, id, id, eventId);

    if (body.action === "approve_split") {
      // Issue #506 (build-note decision 4): a Custom plan (a dated schedule) is approved by the funds approver only; a funds reviewer still sees it but gets 403.
      if (scheduleOf(plan) && !(await isFundsApprover(database, actor))) return json({ error: CUSTOM_APPROVER_ONLY }, 403);
      // Review round 2, item 8: only an undecided custom split of a new-flow record still Awaiting payment; the approval and its evidence in one batch (the event is the claim).
      const eventId = crypto.randomUUID();
      const results = await database.batch([
        claimEvent(eventId, "split_approved", {}, `EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND split_custom = 1 AND split_approved_at IS NULL AND split_declined_at IS NULL)
          AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'awaiting_payment' AND flow_version = 2)`, [id, id]),
        database.prepare(`UPDATE payment_plans SET split_approved_at = ?, split_approved_by = ?, updated_at = ? WHERE submission_id = ? AND split_approved_at IS NULL AND split_declined_at IS NULL AND ${claimed}`).bind(at, actor, at, id, eventId),
      ]);
      if (results[0].meta.changes !== 1) return stale();
      await later(deps, activatePlan(deps, id));
      return done();
    }
    if (body.action === "retry_ghl_write") {
      // Issue #506: a funds reviewer retries a GHL write that failed for good; GHL is read again (see retryGhlPaymentWrite).
      const retried = await retryGhlPaymentWrite(deps, actor, id, body.depositId);
      if (!retried.ok) return stale();
      // The page shows what really happened (written, already in GHL, or not written and why), not a fixed text.
      return json({ ok: true, ghlMessage: retried.message, ghlFailed: retried.failed });
    }
    if (body.action === "resolve_ghl_write") {
      // Issue #506 (QA re-check): GHL was set by hand; the row is closed and Retry is no longer offered. Nothing is sent to GHL.
      // The page asks first (RESOLVE_GHL_CONFIRM); the schema needs `confirmed: true`, checked here too for callers that skip the schema.
      if ((body as { confirmed?: unknown }).confirmed !== true) return json({ error: "Confirm that GHL was set by hand first." }, 400);
      if (!(await resolveGhlPaymentWrite(deps, actor, id, body.depositId))) return stale();
      return json({ ok: true, ghlMessage: "Marked as set by hand in GHL.", ghlFailed: false });
    }
    if (body.action === "retry_activation" || body.action === "retry_welcome") {
      // Review round 4, items 5 and 6: the retry job gave up (after 5 tries, or a staff email). The evidence row is the claim; the reset clears the stop and the count, then the
      // setup (or welcome) runs again now. Completed steps are not sent again (their keys); a further failure goes back to the job.
      const activation = body.action === "retry_activation", eventId = crypto.randomUUID();
      const where = activation ? "activated_at IS NULL AND activation_failed_at IS NOT NULL" : "welcome_sent_at IS NULL AND welcome_failed_at IS NOT NULL AND funds_received_at IS NOT NULL";
      const row = await database.prepare(`SELECT activation_attempts, welcome_attempts FROM payment_plans WHERE submission_id = ? AND ${where}`).bind(id).first<{ activation_attempts: number; welcome_attempts: number }>();
      if (!row) return stale();
      const results = await database.batch([
        claimEvent(eventId, activation ? "activation_retried" : "welcome_retried", { previousAttempts: activation ? row.activation_attempts : row.welcome_attempts },
          `EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND ${where})`, [id]),
        database.prepare(`UPDATE payment_plans SET ${activation ? "activation_failed_at = NULL, activation_attempts = 0" : "welcome_failed_at = NULL, welcome_attempts = 0"}, updated_at = ? WHERE submission_id = ? AND ${where} AND ${claimed}`)
          .bind(at, id, eventId),
      ]);
      if (results[0].meta.changes !== 1) return stale();
      await later(deps, activation ? activatePlan(deps, id) : welcome(deps, id));
      return done();
    }
    if (body.action === "decline_split") {
      // The evidence row is the claim (review item 4): it goes in only while the split is still undecided, and every other write checks for it, so a second click writes nothing.
      const eventId = crypto.randomUUID();
      const results = await database.batch([
        claimEvent(eventId, "split_declined", { reason: body.reason }, `EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND split_custom = 1 AND split_approved_at IS NULL AND split_declined_at IS NULL)
          AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'awaiting_payment' AND flow_version = 2)`, [id, id]),
        database.prepare(`UPDATE payment_plans SET split_declined_at = ?, split_decline_reason = ?, updated_at = ? WHERE submission_id = ? AND split_declined_at IS NULL AND ${claimed}`).bind(at, body.reason, at, id, eventId),
        database.prepare(`UPDATE onboarding_submissions SET status = 'rejected', decision_reason = ?, decided_at = ?, reviewed_by_user_id = ?, version = version + 1, updated_at = ? WHERE id = ? AND status = 'awaiting_payment' AND flow_version = 2 AND ${claimed}`)
          .bind(body.reason, at, actor, at, id, eventId),
      ]);
      if (results[0].meta.changes !== 1) return stale();
      return done();
    }
    if (body.action === "proof_checked") {
      // Review round 2, item 8: a first-payment proof only at Proof uploaded, a second-payment proof only at Funds received; the stamp and its evidence in one batch.
      const payment = await database.prepare("SELECT seq FROM plan_payments WHERE id = ? AND submission_id = ? AND uploaded_at IS NOT NULL AND checked_at IS NULL AND rejected_at IS NULL").bind(body.paymentId, id).first<{ seq: number }>();
      if (!payment) return stale();
      const from = payment.seq === 1 ? "proof_uploaded" : "funds_received", eventId = crypto.randomUUID();
      const results = await database.batch([
        claimEvent(eventId, "proof_checked", { paymentId: body.paymentId, seq: payment.seq },
          `EXISTS (SELECT 1 FROM plan_payments WHERE id = ? AND submission_id = ? AND uploaded_at IS NOT NULL AND checked_at IS NULL AND rejected_at IS NULL)
          AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = ? AND flow_version = 2)`, [body.paymentId, id, id, from]),
        database.prepare(`UPDATE plan_payments SET checked_at = ?, checked_by = ? WHERE id = ? AND checked_at IS NULL AND rejected_at IS NULL AND ${claimed}`).bind(at, actor, body.paymentId, eventId),
      ]);
      if (results[0].meta.changes !== 1) return stale();
      return done();
    }
    if (body.action === "reject_proof") {
      // Review round 2, item 2: only a proof not yet recorded. Recorded money is corrected with Void recorded part, never rejected.
      // Issue #502 (PR B): with the sender, so a parent who sent the proof is told too (an active parent account only).
      const payment = await database.prepare(`SELECT p.seq, a.email AS parent_email FROM plan_payments p LEFT JOIN account a ON a.id = p.uploaded_by AND a.role = 'parent' AND a.status = 'active'
        WHERE p.id = ? AND p.submission_id = ? AND p.rejected_at IS NULL AND p.recorded_at IS NULL AND p.uploaded_at IS NOT NULL`).bind(body.paymentId, id).first<{ seq: number; parent_email: string | null }>();
      if (!payment) return stale();
      // A first-payment proof sends the player back to Awaiting payment (Steps 1 to 5 lock again; what they sent stays stored). A second-payment proof leaves the status (item 9, plan 3).
      const first = payment.seq === 1, from = first ? "proof_uploaded" : "funds_received", eventId = crypto.randomUUID();
      const results = await database.batch([
        claimEvent(eventId, "proof_rejected", { paymentId: body.paymentId, seq: payment.seq, reason: body.reason },
          "EXISTS (SELECT 1 FROM plan_payments WHERE id = ? AND submission_id = ? AND rejected_at IS NULL AND recorded_at IS NULL) AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = ? AND flow_version = 2)", [body.paymentId, id, id, from]),
        database.prepare(`UPDATE plan_payments SET rejected_at = ?, rejected_by = ?, reject_reason = ? WHERE id = ? AND rejected_at IS NULL AND recorded_at IS NULL AND ${claimed}`).bind(at, actor, body.reason, body.paymentId, eventId),
        // Review round 5, item 1: a rejected top-up proof (part of the first payment already recorded) keeps Proof uploaded, as for a short payment: the player sends another
        // proof of the rest and the reviewer can record; only with nothing recorded does the player go back to Awaiting payment.
        ...(first ? [database.prepare(`UPDATE onboarding_submissions SET status = CASE WHEN ${recordedSql(1)} = 0 THEN '${nextPlanStatus("proof_uploaded", "reject_first_proof")}' ELSE status END,
          version = version + 1, updated_at = ? WHERE id = ? AND status = 'proof_uploaded' AND flow_version = 2 AND ${claimed}`)
          .bind(id, at, id, eventId), restoreSplit(eventId)] : []),
      ]);
      if (results[0].meta.changes !== 1) return stale();
      const mail = proofRejectedMail({ to: plan.player_email, playerName: nameOf(plan), reason: body.reason, baseUrl: deps.baseUrl });
      await later(deps, (async () => {
        await sendLogged(deps, id, "player", mail, "proof_rejected");
        if (payerIsSeparate(plan)) await sendLogged(deps, id, "payer", { ...mail, to: plan.payer_email }, "proof_rejected_copy");
        if (payment.parent_email) await sendLogged(deps, id, "parent", proofRejectedMail({ to: payment.parent_email, playerName: nameOf(plan), reason: body.reason, baseUrl: deps.baseUrl, parent: true }), "proof_rejected_parent");
        if (plan.player_account_id) await database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
          .bind(crypto.randomUUID(), plan.player_account_id, "payment_proof_rejected", "We could not confirm your payment", body.reason, "/player/payment", at).run().catch(() => log("payment_notice_failed"));
      })());
      return done();
    }
    if (body.action === "void_payment") {
      /*
       * Review round 2, item 2: Void recorded part corrects a mistyped recorded amount (also a part recorded without an upload). The part stops counting (rejected_at, voided_at,
       * void_reason); the reviewer records the right amount again. First payment: only before Funds received (Proof uploaded or Card link sent), so a player already in never
       * locks silently. Second payment: at Funds received; when the payment is short again only an overdue flag that was cleared opens again (`overdue_reopened`). Reminders and
       * flags already sent are not sent again (their keys stay claimed); a reminder whose window has not come yet still goes out.
       */
      const payment = await database.prepare("SELECT seq, amount_minor FROM plan_payments WHERE id = ? AND submission_id = ? AND rejected_at IS NULL AND recorded_at IS NOT NULL").bind(body.paymentId, id).first<{ seq: number; amount_minor: number | null }>();
      if (!payment) return stale();
      if (payment.seq === 1 && (plan.status === "funds_received" || plan.funds_received_at))
        return json({ error: "Funds received is ticked, so the first payment cannot be voided here. The player is already in; contact the Head of Ops to correct it." }, 409);
      const from = payment.seq === 1 ? plan.status : "funds_received";
      if (payment.seq === 1 ? !["proof_uploaded", "card_link_sent"].includes(from) : plan.status !== "funds_received") return stale();
      // Issue #174: a Custom plan moves on once an instalment is recorded in full; only the instalment now payable can be corrected here.
      if (payment.seq > 1 && payment.seq !== plan.next_seq) return json({ error: "That instalment is closed: the next one is now payable. Contact the Head of Ops to correct it." }, 409);
      const eventId = crypto.randomUUID();
      // Issue #594: the first payment's start date follows the judged total once this part no longer counts (`graceMinor`).
      const firstGrace = payment.seq === 1 ? await judgedOf(database, plan, 1, { cardOnly: from === "card_link_sent", exclude: body.paymentId }).then(
        async after => graceMinor(eurTolerance(dueOf(plan, 1), await readTolerance(database)), after.judged, after.recorded)) : 0;
      const results = await database.batch([
        claimEvent(eventId, "payment_voided", { paymentId: body.paymentId, seq: payment.seq, amount: payment.amount_minor ? euro(payment.amount_minor) : null, reason: body.reason },
          `EXISTS (SELECT 1 FROM plan_payments WHERE id = ? AND submission_id = ? AND rejected_at IS NULL AND recorded_at IS NOT NULL)
          AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = ? AND version = ? AND flow_version = 2)
          AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND ${payment.seq === 1 ? "funds_received_at IS NULL" : "funds_received_at IS NOT NULL"})`, [body.paymentId, id, id, from, plan.version, id]),
        database.prepare(`UPDATE plan_payments SET rejected_at = ?, rejected_by = ?, voided_at = ?, void_reason = ? WHERE id = ? AND rejected_at IS NULL AND recorded_at IS NOT NULL AND ${claimed}`).bind(at, actor, at, body.reason, body.paymentId, eventId),
        // Every action moves the version, so a page opened before the void is stale. Review round 6, item 7: in Proof uploaded, a void that leaves nothing recorded and no proof
        // waiting sends the player back to Awaiting payment (as a rejected first proof does), so the upload and the card rules apply again.
        payment.seq === 1 && from === "proof_uploaded"
          ? database.prepare(`UPDATE onboarding_submissions SET status = CASE WHEN ${recordedSql(1)} = 0 AND NOT EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND seq = 1 AND rejected_at IS NULL AND recorded_at IS NULL)
              THEN '${nextPlanStatus("proof_uploaded", "reject_first_proof")}' ELSE status END, version = version + 1, updated_at = ? WHERE id = ? AND ${claimed}`).bind(id, id, at, id, eventId)
          : database.prepare(`UPDATE onboarding_submissions SET version = version + 1, updated_at = ? WHERE id = ? AND ${claimed}`).bind(at, id, eventId),
        ...(payment.seq === 1 ? [firstFundsStatement(from === "card_link_sent", eventId, firstGrace)] : []),
        // Issue #594: the write-off of a shortfall belongs to the recording that completed the instalment; with this part gone no part keeps it (the next recording decides again).
        database.prepare(`UPDATE plan_payments SET written_off_minor = NULL, written_off_currency = NULL WHERE submission_id = ? AND seq = ? AND written_off_minor IS NOT NULL AND ${claimed}`).bind(id, payment.seq, eventId),
        // Issue #344: the recorded total changed, so an allowance given on the instalment now payable (accepted within the tolerance, or overridden) no longer stands.
        ...(payment.seq >= 2 ? [database.prepare(`UPDATE payment_plans SET next_due_allowance_minor = 0, updated_at = ? WHERE submission_id = ? AND next_seq = ? AND next_due_allowance_minor > 0 AND ${claimed}`).bind(at, id, payment.seq, eventId)] : []),
        ...(payment.seq === 1 && from === "proof_uploaded" ? [restoreSplit(eventId)] : []),
        ...(payment.seq >= 2 ? [
          database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'overdue_reopened',?,'{}' FROM payment_plans WHERE submission_id = ? AND overdue_flag_at IS NOT NULL AND overdue_cleared_at IS NOT NULL
            AND ${recordedSql(payment.seq)} < ${nextDueSql("payment_plans")} AND ${claimed}`).bind(crypto.randomUUID(), id, at, actor, id, id, eventId),
          database.prepare(`UPDATE payment_plans SET overdue_cleared_at = NULL, updated_at = ? WHERE submission_id = ? AND overdue_flag_at IS NOT NULL AND overdue_cleared_at IS NOT NULL
            AND ${recordedSql(payment.seq)} < ${nextDueSql("payment_plans")} AND ${claimed}`).bind(at, id, id, eventId),
          // Issue #599: the instalment is short again, so the late-payment flags that the recording had resolved are open again (the pause is computed and returns by itself).
          database.prepare(`UPDATE admin_flags SET resolved_at = NULL, resolved_by = NULL WHERE submission_id = ? AND resolved_by = 'system' AND kind IN ('second_payment_overdue', 'payment_28_days_overdue')
            AND (${startsWithSql("once_key")} OR ${startsWithSql("once_key")}) AND ${recordedSql(payment.seq)} < (SELECT ${nextDueSql("p")} FROM payment_plans p WHERE p.submission_id = ?) AND ${claimed}`)
            .bind(id, `second_payment_overdue:${id}:${payment.seq}:`, `payment_28_days_overdue:${id}:${payment.seq}:`, id, id, eventId),
        ] : []),
        // Issue #176 (decision Q11): an invoice already made (or maybe made: a try ran) for this payment is marked for a void in Zoho Books by hand; one not started is dropped.
        database.prepare(`UPDATE plan_invoices SET status = 'void_pending', void_requested_at = ?, updated_at = ? WHERE payment_id = ? AND status != 'void_pending'
          AND (status IN ('issuing', 'issued') OR zoho_invoice_id IS NOT NULL OR attempts > 0) AND ${claimed}`).bind(at, at, body.paymentId, eventId),
        database.prepare(`DELETE FROM plan_invoices WHERE payment_id = ? AND status IN ('waiting_details', 'waiting_vat', 'ready') AND zoho_invoice_id IS NULL AND attempts = 0 AND ${claimed}`).bind(body.paymentId, eventId),
      ]);
      if (results[0].meta.changes !== 1) return stale();
      if (results[results.length - 2].meta.changes === 1) await later(deps, invoiceVoidPending(deps, plan, body.paymentId, at));
      return done();
    }
    if (body.action === "record_payment") {
      const seq = body.seq;
      // Issue #344: money from an Airwallex deposit (a convert task; the webhook in PR B) may be recorded from Awaiting payment with no proof: the player moves to Proof uploaded with it.
      const fromAwaiting = seq === 1 && options.source === "airwallex" && plan.status === "awaiting_payment";
      if (seq >= 2) {
        // Issue #174: only the later instalment now payable (2 for a plain split; a Custom plan's next one, in order).
        if (seq !== plan.next_seq) return json({ error: `Instalment ${plan.next_seq} is the one payable now.` }, 409);
        // Phase 3 (item 9): the second split payment, at Funds received, by bank transfer. The status stays; recording it counts as checked; recording it in full clears the overdue flag (item 10).
        if (plan.status !== "funds_received" || !hasSecondPayment(plan)) return json({ error: "There is no second payment to record." }, 409);
        if (body.method !== "bank_transfer") return json({ error: "Split payments are by bank transfer." }, 409);
      } else {
        if (!["proof_uploaded", "card_link_sent"].includes(plan.status) && !fromAwaiting) return stale();
        if (body.method === "card" && plan.status !== "card_link_sent") return json({ error: "Card payments are recorded after a card link was sent." }, 409);
        // Card link sent is paid through Shopify only; a transfer in progress means a return to bank transfer first (item 7).
        if (body.method !== "card" && plan.status === "card_link_sent") return json({ error: "This player pays by card. Return them to bank transfer first if a transfer is in progress." }, 409);
      }
      // A payment is recorded once per proof (review item 6: a recorded payment is never overwritten). A short transfer is topped up by a further recording until it covers the amount due.
      // Review round 2, item 9: in Card link sent only card parts count toward the total.
      const cardOnly = seq === 1 && plan.status === "card_link_sent";
      const { results: rows } = await database.prepare(`SELECT id, seq, amount_minor, currency, received_minor, rejected_at, reject_reason, uploaded_at, recorded_at FROM plan_payments WHERE submission_id = ? AND seq = ? AND rejected_at IS NULL${cardOnly ? " AND (recorded_at IS NULL OR method = 'card')" : ""}`)
        .bind(id, seq).all<PaymentPart & JudgedPart & { id: string }>();
      const due = seq >= 2 ? plan.next_due_minor ?? plan.split_second_minor ?? 0 : dueOf(plan, seq), before = recordedMinor(rows, seq), pending = rows.find(row => !row.recorded_at);
      if (!pending && instalmentCovered(rows, seq, plan, due, seq >= 2 ? plan.next_due_allowance_minor ?? 0 : 0)) return json({ error: "This payment is already recorded in full." }, 409);
      // Issue #176 (decision Q4): the currency and the amount actually received go on the payment (`currency`, `received_minor`) for the invoice; `amount_minor` stays the euro value
      // that counts toward the price. Two ways to record it:
      // - Issue #180: `amount` is in `currency` (EUR when left out) and its euro value is worked out at the rate locked on the offer (rounded down; `paid_rate` keeps the rate,
      //   EUR per unit). Anything below the locked quote of what was due is flagged (staff can still record it; the rest stays due).
      // - Issue #176: with `receivedAmount`, `amount` is the euro value and `receivedAmount` what arrived in `currency` (a currency without a locked rate, or another rate).
      const currency = body.currency ?? "EUR", rates = lockedRatesOf(plan), rate = currency === "EUR" || body.receivedAmount !== undefined ? undefined : rates[currency];
      if (currency !== "EUR" && body.receivedAmount === undefined && !rate)
        return json({ error: `There is no locked ${currency} rate on this offer. Record the payment in EUR, in a currency listed in the form, or with the amount received in ${currency}.`, fields: { currency: "Choose a listed currency." } }, 409);
      // Issue #257: exactly a fixed amount locked on the offer counts as its EUR price; anything else converts at the locked (or implied) rate.
      const fixed = fixedQuotesOf(plan), eurAmount = rate ? receivedEurMinor(body.amount, currency, rate, fixed) : body.amount;
      const receivedMinor = currency === "EUR" ? body.amount : body.receivedAmount ?? body.amount;
      if (eurAmount <= 0) return json({ error: "Enter the amount received.", fields: { amount: "Enter the amount received." } }, 400);
      const quote = body.receivedAmount === undefined ? quoteMinor(Math.max(due - before, 0), currency, rates, fixed) : undefined, shortBy = quote === undefined ? 0 : Math.max(quote - receivedMinor, 0);
      const paidRate = rate ? invertRate(rate) : null;
      const paymentId = pending?.id ?? crypto.randomUUID(), total = before + eurAmount, eventId = crypto.randomUUID();
      // Issue #594: the tolerance decision counts money in another currency at the locked rate (`judgedPartOf`), what the family was told to send.
      const judged = judgedMinor(rows, seq, plan) + judgedPartOf(plan)({ amount_minor: eurAmount, currency, received_minor: receivedMinor }), covered = judged >= due;
      const shopify = seq === 1 ? body.shopifyOrder || null : null;
      // Issue #363 (R2 §5.1): money in another currency that landed in Revolut is not converted by the portal: a convert task opens at once (the EUR value counted is the locked
      // rate's). Entering the EUR amount on it records no second payment (payment-tasks.ts).
      const receivedIn = body.method === "bank_transfer" ? body.receivedIn ?? null : null, revolutConvert = receivedIn === "revolut" && currency !== "EUR";
      const source = options.source ?? "staff", depositId = options.depositId ?? null;
      // Issue #344: the tolerance check (`toleranceCheck`). Issue #452 (R2 §5.1): while this instalment has Revolut money waiting for its EUR amount (this recording, or an open
      // Revolut convert task), the check waits: entering the EUR amount on the convert task runs it on the real figure (Funds received, or the instalment advance, waits too).
      const deferred = revolutConvert || await revolutConvertOpen(database, id, seq);
      const check = deferred ? null : await toleranceCheck(database, plan, { seq, due, total, judged, method: body.method, currency, amountMinor: receivedMinor, paymentId, depositId, at, actor, cardOnly }, eventId);
      const accepted = check?.accepted ?? false, task = check?.task ?? null;
      // The claim: the state this page read (the waiting proof unrecorded, or no proof waiting) and the status. Review round 3, item 4: in both cases the recorded total must be
      // the one this page read, so a part voided (or recorded) in between makes this a 409 instead of a total computed on stale numbers.
      const unchanged = `EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = ? AND flow_version = 2) AND ${pending
        ? "EXISTS (SELECT 1 FROM plan_payments WHERE id = ? AND rejected_at IS NULL AND recorded_at IS NULL)"
        : `NOT EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND seq = ${seq} AND rejected_at IS NULL AND recorded_at IS NULL)`} AND ${recordedSql(seq, cardOnly)} = ?`;
      const results = await database.batch([
        claimEvent(eventId, "payment_recorded", { paymentId, seq, method: body.method, amount: euro(eurAmount), receivedOn: body.receivedOn, ...(shopify ? { shopifyOrder: shopify } : {}),
          currency, received: moneyMinor(receivedMinor, currency), ...(quote !== undefined ? { quote: moneyMinor(quote, currency) } : {}), ...(paidRate ? { rate: paidRate } : {}),
          ...(shortBy ? { shortOfQuote: moneyMinor(shortBy, currency) } : {}), totalRecorded: euro(total), ...(covered ? {} : { stillDue: euro(due - judged) }),
          ...(source !== "staff" ? { source } : {}), ...(depositId ? { depositId } : {}), ...(receivedIn ? { receivedIn } : {}) }, unchanged, [id, plan.status, ...(pending ? [paymentId] : [id]), id, before]),
        // Issue #690 (decision 6): recording the payment stamps the proof it records as checked (the UPDATE below, by the same person at the same time), and the evidence log still gets `proof_checked`
        // as its own event, as the separate Proof checked button wrote it. Only for an uploaded proof still unchecked inside this batch, so a check landing meanwhile is never logged twice.
        ...(pending?.uploaded_at ? [database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM plan_events WHERE id = ?) AND EXISTS (SELECT 1 FROM plan_payments WHERE id = ? AND checked_at IS NULL)")
          .bind(crypto.randomUUID(), id, at, "proof_checked", actor, JSON.stringify({ paymentId, seq, via: "record_payment" }), eventId, paymentId)] : []),
        pending
          ? database.prepare(`UPDATE plan_payments SET method = ?, amount_minor = ?, currency = ?, received_minor = ?, paid_rate = ?, received_on = ?, shopify_order = ?, recorded_at = ?, recorded_by = ?, checked_at = COALESCE(checked_at, ?), checked_by = COALESCE(checked_by, ?),
              source = ?, deposit_id = ?, received_in = ? WHERE id = ? AND rejected_at IS NULL AND recorded_at IS NULL AND ${claimed}`).bind(body.method, eurAmount, currency, receivedMinor, paidRate, body.receivedOn, shopify, at, actor, at, actor, source, depositId, receivedIn, paymentId, eventId)
          : database.prepare(`INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, currency, received_minor, paid_rate, received_on, shopify_order, recorded_at, recorded_by, checked_at, checked_by, created_at, source, deposit_id, received_in) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${claimed}`)
            .bind(paymentId, id, seq, body.method, eurAmount, currency, receivedMinor, paidRate, body.receivedOn, shopify, at, actor, at, actor, at, source, depositId, receivedIn, eventId),
        ...(revolutConvert ? revolutConvertStatements(database, { submissionId: id, seq, paymentId, currency, amountMinor: receivedMinor, eurMinor: eurAmount, dueMinor: due, at, actor }, eventId) : []),
        // Issue #344: Airwallex money with no proof moves the player to Proof uploaded (their reminders stop as after an upload).
        ...(fromAwaiting ? [database.prepare(`UPDATE onboarding_submissions SET status = 'proof_uploaded', version = version + 1, updated_at = ? WHERE id = ? AND status = 'awaiting_payment' AND flow_version = 2 AND ${claimed}`).bind(at, id, eventId)] : []),
        ...(check?.statements ?? []),
      ]);
      if (results[0].meta.changes !== 1) return stale();
      // Issue #594: a top-up that brings the instalment within the tolerance ends its "Short payment over tolerance" flags.
      if (accepted) await later(deps, resolveShortPaymentFlags(database, id, seq, actor, at));
      // Issue #337 (PR B): email 30 (the last instalment paid in full), once. Issue #594: email 28 (over the tolerance) goes right after, below.
      await later(deps, paymentRecordedMails(deps, plan, { seq, accepted }));
      if (accepted) await later(deps, recordReferralReward(database, id));
      // Issue #594: a bank transfer short by more than the tolerance: email 28 to the player and the payer, and the admin flag, at once.
      if (task === "short_payment") await later(deps, shortPaymentNotices(deps, plan, { seq, dueMinor: due, eurMinor: total, currency }));
      // Issue #176: a second payment is a confirmed receipt at once (the first waits for Funds received): its invoice.
      if (seq >= 2) await later(deps, processInvoices(deps, id));
      return json({ ok: true,
        ...(shortBy && quote !== undefined ? { shortOfQuote: moneyMinor(shortBy, currency), quote: moneyMinor(quote, currency) } : {}), accepted, ...(task ? { task } : {}) });
    }
    if (body.action === "retry_invoice") {
      // Issue #176: the job gave up on this invoice (INVOICE_MAX_ATTEMPTS). The evidence row is the claim; the row is ready again with its tries reset, and is issued now.
      const eventId = crypto.randomUUID(), where = "payment_id = ? AND submission_id = ? AND status = 'failed'";
      const results = await database.batch([
        claimEvent(eventId, "invoice_retried", { paymentId: body.paymentId }, `EXISTS (SELECT 1 FROM plan_invoices WHERE ${where})`, [body.paymentId, id]),
        database.prepare(`UPDATE plan_invoices SET status = 'ready', attempts = 0, failed_notified_at = NULL, updated_at = ? WHERE ${where} AND ${claimed}`).bind(at, body.paymentId, id, eventId),
      ]);
      if (results[0].meta.changes !== 1) return stale();
      await later(deps, processInvoices(deps, id));
      return done();
    }
    if (body.action === "approve_due_date" || body.action === "decline_due_date") return dueDateAction(deps, plan, body, { actor, at, stale, done, claimEvent, claimed });
    if (body.action === "set_second_date") return setSecondDate(deps, plan, body, { actor, at, stale, done, claimEvent, claimed });
    if (body.action === "second_reminders") return setSecondReminders(deps, plan, body, { actor, at, stale, done, claimEvent, claimed });
    if (body.action === "issue_card_link") return issueCardLink(deps, plan, body, { actor, at, stale, done, claimEvent, claimed });
    // Issue #180: a staff-issued card link has its own Invoice cancelled and Return to bank transfer (no card request behind it).
    if ((body.action === "invoice_cancelled" || body.action === "return_to_bank") && !(await openCard(database, id)) && await openCardLink(database, id))
      return cardLinkAction(deps, plan, body, { actor, at, stale, done, claimEvent, claimed });
    if (body.action === "approve_card" || body.action === "decline_card" || body.action === "contact_first" || body.action === "invoice_cancelled" || body.action === "return_to_bank")
      return cardAction(deps, plan, body, { actor, at, stale, done });
    // funds_received: the recorded parts of the first payment add up to the amount due.
    // Review round 2, item 9: in Card link sent only card parts count (the total, the claim and the event).
    const cardOnly = plan.status === "card_link_sent";
    const { results: parts } = await database.prepare(`SELECT id, amount_minor, currency, received_minor, received_on, method, shopify_order FROM plan_payments WHERE submission_id = ? AND seq = 1 AND rejected_at IS NULL AND recorded_at IS NOT NULL${cardOnly ? " AND method = 'card'" : ""} ORDER BY received_on, created_at`)
      .bind(id).all<{ id: string; amount_minor: number; currency: string | null; received_minor: number | null; received_on: string; method: string; shopify_order: string | null }>();
    const due = dueOf(plan, 1), next = nextPlanStatus(plan.status, "funds_received");
    if (!next) return stale();
    if (!parts.length) return json({ error: "Record the payment (method, amount and date) before you tick Funds received." }, 409);
    // Issue #452: Revolut money in another currency counts only once its EUR amount is entered (the convert task runs the tolerance check, and ticks Funds received when accepted).
    if (await revolutConvertOpen(database, id, 1)) return json({ error: REVOLUT_PENDING }, 409);
    // Review round 2, item 4: the second due date counts from the EARLIEST qualifying funds date of the first payment.
    const received = parts.reduce((sum, row) => sum + row.amount_minor, 0), last = parts[parts.length - 1], earliest = parts[0];
    // Issue #344: within the tolerance short (or over) counts as paid in full ("Accept as paid in full"), logged as FX variance. More than it short is blocked unless the funds
    // approver overrides the short payment task (`options.override`, with the reason).
    // Issue #594 (spec 4.3): money in another currency counts at the locked rate (`judgedPartOf`); `received` stays the booked euros (the claim and the event).
    const judge = judgedPartOf(plan), judged = parts.reduce((sum, row) => sum + judge(row), 0);
    const rule = await readTolerance(database), tolerance = eurTolerance(due, rule), variance = judged - due, override = options.override;
    if (!toleranceAccepts(judged, due, rule) && !override)
      return json({ error: `The amount received is ${euro(due - judged)} short, more than the ${euro(tolerance)} tolerance. The player and the payer were emailed the balance (email 28). Wait for the top-up, or ask the funds approver to override.`, amountStillDue: euro(due - judged) }, 409);
    // Card (PDF): a confirmed Shopify payment, recorded as card with the order number.
    let shopify: string | null = null;
    if (plan.status === "card_link_sent") {
      shopify = parts.find(row => row.method === "card" && row.shopify_order)?.shopify_order ?? null;
      if (!shopify) return json({ error: "Record the card payment (amount, date and Shopify order number) before you tick Funds received." }, 409);
    }
    const eventId = crypto.randomUUID();
    // Issue #908: a payment sent to GHL while it was short went with no next due date; Funds received sets one. An Airwallex deposit accepted now sends its own write after this.
    const ghlDate = options.source === "airwallex" ? null : await dueDateStatements(database, { ...plan, funds_received_at: at, first_funds_on: earliest.received_on }, at, eventId);
    const results = await database.batch([
      // The claim: the status and version this page read, and the recorded total it checked.
      claimEvent(eventId, "funds_received", { method: shopify ? "card" : last.method, amount: euro(received), receivedOn: last.received_on, firstFundsOn: earliest.received_on, ...(shopify ? { shopifyOrder: shopify } : {}), ...(plan.paid_in_full_at ? { closedAsFull: true } : {}),
        ...(variance !== 0 ? { due: euro(due), variance: signedEuro(variance) } : {}), ...(override ? { override: true, reason: override.reason } : {}), ...(options.source && options.source !== "staff" ? { source: options.source } : {}) },
        `EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = ? AND version = ? AND flow_version = 2) AND ${recordedSql(1, cardOnly)} = ?${override ? " AND EXISTS (SELECT 1 FROM payment_tasks WHERE id = ? AND kind = 'short_payment' AND status = 'open')" : ""}`,
        [id, plan.status, plan.version, id, received, ...(override ? [override.taskId] : [])]),
      // Issue #344: the variance within the tolerance (either way) is kept on the record; an override closes its task and is logged with the reason.
      ...(variance !== 0 && Math.abs(variance) <= tolerance ? [afterClaim(database, { submissionId: id, kind: "fx_variance", at, actor, detail: { seq: 1, due: euro(due), received: euro(judged), variance: signedEuro(variance), varianceMinor: variance, toleranceMinor: tolerance } }, eventId)] : []),
      ...(override ? [
        afterClaim(database, { submissionId: id, kind: "payment_overridden", at, actor, detail: { seq: 1, taskId: override.taskId, due: euro(due), received: euro(received), short: euro(due - received), reason: override.reason } }, eventId),
        database.prepare(`UPDATE payment_tasks SET status = 'done', outcome = 'overridden', reason = ?, done_by = ?, done_at = ? WHERE id = ? AND status = 'open' AND ${claimed}`).bind(override.reason, actor, at, override.taskId, eventId),
      ] : []),
      database.prepare(`UPDATE onboarding_submissions SET status = 'funds_received', version = version + 1, updated_at = ?, decided_at = ?, reviewed_by_user_id = ? WHERE id = ? AND status = ? AND flow_version = 2 AND ${claimed}`)
        .bind(at, at, actor, id, plan.status, eventId),
      database.prepare(`UPDATE payment_plans SET funds_received_at = ?, funds_received_by = ?, first_funds_on = ?, updated_at = ? WHERE submission_id = ? AND funds_received_at IS NULL AND ${claimed}`)
        .bind(at, actor, earliest.received_on, at, id, eventId),
      // Issue #178: a split paid in full closes as Full (the split stays in split_saved_json): no second payment, no reminders, no overdue flag.
      database.prepare(`UPDATE payment_plans SET payment_option = 'full', updated_at = ? WHERE submission_id = ? AND payment_option = 'split' AND paid_in_full_at IS NOT NULL AND ${claimed}`).bind(at, id, eventId),
      // Issue #186: a plan paid in full (Full, "I paid in full" or a card link) is fully paid now: stamp it (once).
      ...outreachStatements(database, id, at, actor, eventId, "(payment_option = 'full' OR paid_in_full_card = 1 OR paid_in_full_at IS NOT NULL)", [], { via: "funds_received" }),
      // A paid card request is closed (its link is spent), and so is a staff-issued card link (issue #180).
      database.prepare(`UPDATE card_requests SET closed_at = ? WHERE submission_id = ? AND closed_at IS NULL AND ${claimed}`).bind(at, id, eventId),
      database.prepare(`UPDATE card_links SET closed_at = ? WHERE submission_id = ? AND closed_at IS NULL AND ${claimed}`).bind(at, id, eventId),
      // Issue #164: CV answers sent while the player was held reach CV Review now; their admins' notice is written here, read in SQL after the status update (a no-op if the claim lost).
      fundsReceivedCvNotice(database, id, at),
      // Issue #819: the same for footage sent while the player waited for funds: it reaches the video queue now.
      fundsReceivedVideoNotice(database, id, at),
      fundsReceivedShortlistNotice(database, id, at),
      // Issue #822: and for a player who still has too few clips to send.
      fundsReceivedTooFewClipsNotice(database, id, at),
      ...(ghlDate?.statements ?? []),
    ]);
    if (results[0].meta.changes !== 1) return stale();
    if (ghlDate) await later(deps, runGhlPaymentWrite(deps, ghlDate.key));
    // Issue #594: funds received (within the tolerance, or the approver's override) ends the first payment's "Short payment over tolerance" flags.
    await later(deps, resolveShortPaymentFlags(database, id, 1, actor, at));
    // Issue #796: a referred friend who paid in full now earns the referrer a reward (recorded only).
    await later(deps, recordReferralReward(database, id));
    // Issue #176: the first payment's receipts are confirmed now: their invoices (waiting for the invoice details or the VAT tick if needed).
    await later(deps, welcome(deps, id).then(() => processInvoices(deps, id)));
    return done();
  } catch { log("payment_plan_action_failed"); return json({ error: "The change could not be saved. Try again." }, 500); }
}

/**
 * Issue #186: the fully paid stamp, once, when the plan is fully paid: the event `club_outreach_started` and the stamp (names kept; issue #391: outreach starts at CV and video approval), both only while the stamp is empty and `where` (SQL on
 * payment_plans, with `binds`) holds, after the claim `eventId` of the batch.
 */
function outreachStatements(database: D1Database, id: string, at: string, actor: string, eventId: string, where: string, binds: unknown[], detail: Record<string, unknown>): D1PreparedStatement[] {
  const claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
  const notStarted = "NOT EXISTS (SELECT 1 FROM payment_plan_extras WHERE submission_id = payment_plans.submission_id AND club_outreach_started_at IS NOT NULL)";
  return [
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'club_outreach_started',?,? FROM payment_plans WHERE submission_id = ? AND ${notStarted} AND ${where} AND ${claimed}`)
      .bind(crypto.randomUUID(), id, at, actor, JSON.stringify(detail), id, ...binds, eventId),
    database.prepare(`INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at) SELECT submission_id, ? FROM payment_plans WHERE submission_id = ? AND ${notStarted} AND ${where} AND ${claimed}
      ON CONFLICT(submission_id) DO UPDATE SET club_outreach_started_at = excluded.club_outreach_started_at WHERE payment_plan_extras.club_outreach_started_at IS NULL`).bind(at, id, ...binds, eventId),
  ];
}

/** Issue #344: a signed euro amount for the evidence log ("+€5.00", "-€10.00"). */
export const signedEuro = (minor: number) => `${minor < 0 ? "-" : "+"}${euro(Math.abs(minor))}`;
/** Issue #344: an evidence row written only when the batch's claim `eventId` went in (the claim pattern of `planAction`). */
export const afterClaim = (database: D1Database, input: { submissionId: string; kind: string; at: string; actor: string | null; detail: Record<string, unknown> }, eventId: string) =>
  database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM plan_events WHERE id = ?)")
    .bind(crypto.randomUUID(), input.submissionId, input.at, input.kind, input.actor, JSON.stringify(input.detail), eventId);

/**
 * Review round 6, item 4: the second due date counts from the earliest valid (not voided) recorded part of the first payment once those parts cover it (within `tolerance`), not
 * only at the Funds received tick; a void that leaves it short clears it again. After the claim `eventId`, before Funds received only.
 */
function firstFundsOnStatement(database: D1Database, plan: PlanRow, input: { cardOnly: boolean; tolerance: number; at: string }, eventId: string) {
  const id = plan.submission_id, card = input.cardOnly ? " AND method = 'card'" : "";
  return database.prepare(`UPDATE payment_plans SET first_funds_on = CASE WHEN ${recordedSql(1, input.cardOnly)} + ${Math.trunc(input.tolerance)} >= ?
      THEN (SELECT MIN(received_on) FROM plan_payments WHERE submission_id = ? AND seq = 1 AND rejected_at IS NULL AND recorded_at IS NOT NULL${card}) ELSE NULL END, updated_at = ?
    WHERE submission_id = ? AND funds_received_at IS NULL AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?)`).bind(id, dueOf(plan, 1), id, input.at, id, eventId);
}

/** Issue #452: the instalment has Revolut money in another currency whose EUR amount is not entered yet (an open convert task with no deposit). */
export const revolutConvertOpen = async (database: D1Database, submissionId: string, seq: number) =>
  !!(await database.prepare("SELECT 1 AS n FROM payment_tasks WHERE submission_id = ? AND seq = ? AND kind = 'convert' AND deposit_id IS NULL AND status = 'open'").bind(submissionId, seq).first<{ n: number }>());
export const REVOLUT_PENDING = "Revolut money in another currency is waiting for its EUR amount. Enter it on the convert task first: the tolerance check runs on it.";

/**
 * Issue #344: the tolerance check on an instalment whose recorded total is now `total` (EUR minor units), as statements after the claim `eventId` that run after the payment writes.
 * The tolerance is €15 by default. Within it either way the instalment counts as paid in full (the first payment at Funds received, a later one now) and the difference is logged
 * as `fx_variance`; more than it short opens a funds reviewer task (issue #594: email 28 and the admin flag go out at once, `shortPaymentNotices`); more than it over counts as paid and opens a task for the funds
 * approver (refund or keep as credit, recorded only). Tasks are for bank transfers, as email 28 was. QA F3: the effective tolerance (never more than half the amount due), and
 * €0 or less is never accepted. Issue #452: shared by Record payment and the Revolut convert task (entering the EUR amount), so both use one rule.
 */
export async function toleranceCheck(database: D1Database, plan: PlanRow, input: { seq: number; due: number; total: number; judged: number; method: string; currency: string; amountMinor: number; paymentId: string | null;
  depositId: string | null; at: string; actor: string; cardOnly: boolean }, eventId: string) {
  const id = plan.submission_id, { seq, due, total, judged, at, actor } = input, claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
  // Issue #594 (spec 4.3): the decision is on `judged` (money in another currency at the locked rate: what the family was told to send); `total` is the booked euros, which the SQL
  // checks of the batch read, so they get the tolerance moved by the difference (`graceMinor`).
  const rule = await readTolerance(database), tolerance = eurTolerance(due, rule), accepted = toleranceAccepts(judged, due, rule), variance = judged - due, grace = graceMinor(tolerance, judged, total);
  const task: "short_payment" | "over_payment" | null = input.method !== "bank_transfer" ? null : !accepted ? "short_payment" : variance > tolerance ? "over_payment" : null;
  const varianceDetail = { seq, due: euro(due), received: euro(judged), variance: signedEuro(variance), varianceMinor: variance, toleranceMinor: tolerance };
  const statements: D1PreparedStatement[] = [
    // Issue #344: a later instalment within the tolerance either way is paid in full now (logged as FX variance); its shortfall becomes the allowance, so every "recorded in full"
    // check below and in the jobs treats it as paid. The overdue flag clears only on the balance after this write (round 3, item 4).
    ...(seq >= 2 ? [
      ...(accepted && variance !== 0 && variance <= tolerance ? [afterClaim(database, { submissionId: id, kind: "fx_variance", at, actor, detail: varianceDetail }, eventId)] : []),
      // Only an accepted instalment advances, writes the allowance or is fully paid: a short one (judged) stays open however many euros the market booked.
      ...(accepted ? paidInFullStatements(database, plan, seq, at, actor, eventId, { tolerance: grace, judgedShort: Math.max(due - judged, 0) }) : []),
    ] : [firstFundsOnStatement(database, plan, { cardOnly: input.cardOnly, tolerance: grace, at }, eventId)]),
    // Issue #344: the payment tasks. A short payment's open task follows the latest recording; once the instalment is accepted it is done ("paid").
    ...(task ? [taskStatement(database, { kind: task, submissionId: id, seq, paymentId: input.paymentId, currency: input.currency, amountMinor: input.amountMinor, eurMinor: total, dueMinor: due, at, depositId: input.depositId }, eventId),
      database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'payment_task_opened',?,? WHERE ${claimed}`)
        .bind(crypto.randomUUID(), id, at, actor, JSON.stringify({ task, seq, due: euro(due), received: euro(judged), [task === "short_payment" ? "short" : "over"]: euro(Math.abs(variance)) }), eventId)] : []),
    // Issue #594: a bank transfer accepted within the tolerance is paid in full with the booked shortfall written off, on the payment that completed it, so it can be booked in Zoho. The
    // instalment's earlier write-off is cleared first (a later part may have made up the difference).
    ...(input.method === "bank_transfer" && input.paymentId ? [
      database.prepare(`UPDATE plan_payments SET written_off_minor = NULL, written_off_currency = NULL WHERE submission_id = ? AND seq = ? AND written_off_minor IS NOT NULL AND ${claimed}`).bind(id, seq, eventId),
      // Zoho books euros: what is written off is the booked euro shortfall, whatever the locked-rate verdict.
      ...(accepted && due > total ? [database.prepare(`UPDATE plan_payments SET written_off_minor = ?, written_off_currency = 'EUR' WHERE id = ? AND ${claimed}`).bind(due - total, input.paymentId, eventId)] : []),
    ] : []),
    ...(accepted ? [database.prepare(`UPDATE payment_tasks SET status = 'done', outcome = 'paid', eur_minor = ?, done_by = ?, done_at = ? WHERE kind = 'short_payment' AND submission_id = ? AND seq = ? AND status = 'open' AND ${claimed}`)
      .bind(total, actor, at, id, seq, eventId)] : []),
  ];
  return { accepted, task, tolerance, variance, statements };
}

/**
 * Issue #344: a later instalment (`seq` >= 2, the one now payable) counts as paid in full, after the claim `eventId` of the batch. First the allowance: its shortfall, only while it is
 * short and, with `tolerance`, within it (`override`: any shortfall, the funds approver's decision). Then, on the balance after that, as for a payment recorded in full: the overdue
 * flag clears, the next instalment opens (its allowance back to 0) or, on the last one, the plan is fully paid.
 */
export function paidInFullStatements(database: D1Database, plan: PlanRow, seq: number, at: string, actor: string, eventId: string, rule: ({ tolerance: number } | { override: true }) & { judgedShort: number }): D1PreparedStatement[] {
  const id = plan.submission_id, claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
  const within = "tolerance" in rule ? ` AND ${recordedSql(seq)} + ${Math.trunc(rule.tolerance)} >= ${nextAmountSql("payment_plans")}` : "";
  return [
    // The allowance covers the booked shortfall and the judged one (`instalmentCovered` reads the judged total, the SQL below the booked one), so both agree it is paid.
    database.prepare(`UPDATE payment_plans SET next_due_allowance_minor = MAX(${nextAmountSql("payment_plans")} - ${recordedSql(seq)}, ?), updated_at = ? WHERE submission_id = ? AND next_seq = ?
        AND (${recordedSql(seq)} < ${nextAmountSql("payment_plans")} OR ? > 0)${within} AND ${claimed}`).bind(id, Math.trunc(rule.judgedShort), at, id, seq, id, Math.trunc(rule.judgedShort), ...(within ? [id] : []), eventId),
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'overdue_cleared',?,'{}' FROM payment_plans WHERE submission_id = ? AND overdue_flag_at IS NOT NULL AND overdue_cleared_at IS NULL
      AND ${recordedSql(seq)} >= ${nextDueSql("payment_plans")} AND ${claimed}`).bind(crypto.randomUUID(), id, at, actor, id, id, eventId),
    database.prepare(`UPDATE payment_plans SET overdue_cleared_at = ?, updated_at = ? WHERE submission_id = ? AND overdue_flag_at IS NOT NULL AND overdue_cleared_at IS NULL
      AND ${recordedSql(seq)} >= ${nextDueSql("payment_plans")} AND ${claimed}`).bind(at, at, id, id, eventId),
    // Issue #599 (spec 4.8): paying the balance lifts the program pause (computed, so nothing to clear) and resolves the team's two late-payment flags of this instalment.
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'program_pause_lifted',?,? FROM payment_plans WHERE submission_id = ?
      AND EXISTS (SELECT 1 FROM admin_flags WHERE submission_id = ? AND kind = 'payment_28_days_overdue' AND resolved_at IS NULL AND ${startsWithSql("once_key")})
      AND ${recordedSql(seq)} >= ${nextDueSql("payment_plans")} AND ${claimed}`).bind(crypto.randomUUID(), id, at, actor, JSON.stringify({ seq }), id, id, `payment_28_days_overdue:${id}:${seq}:`, id, eventId),
    database.prepare(`UPDATE admin_flags SET resolved_at = ?, resolved_by = 'system' WHERE submission_id = ? AND kind IN ('second_payment_overdue', 'payment_28_days_overdue') AND resolved_at IS NULL
      AND (${startsWithSql("once_key")} OR ${startsWithSql("once_key")}) AND ${recordedSql(seq)} >= (SELECT ${nextDueSql("p")} FROM payment_plans p WHERE p.submission_id = ?) AND ${claimed}`)
      .bind(at, id, `second_payment_overdue:${id}:${seq}:`, `payment_28_days_overdue:${id}:${seq}:`, id, id, eventId),
    ...advanceStatements(database, plan, seq, at, eventId),
    // Issue #186: the last payment recorded in full: the plan is fully paid, stamp it (once).
    ...(seq === (scheduleOf(plan)?.length ?? 2) ? outreachStatements(database, id, at, actor, eventId, `next_seq = ${seq} AND ${recordedSql(seq)} >= ${nextDueSql("payment_plans")}`, [id], { via: "last_payment", seq }) : []),
  ];
}

/**
 * Issue #344: the payment task kinds. PR A: `short_payment`, `over_payment`, `convert`. PR B (an Airwallex deposit the portal could not finish): `unmatched` (an FXP reference that
 * matches no player with a payment due, or several), `expired_offer`, `card_link` (the player pays by card link), `not_due` (an instalment not due yet) and `check_deposit` (a
 * matched deposit the portal could not record, or could not read).
 */
/** Issue #359 adds `plan_change_request`: the player's "Request a change to my plan" (no money; closed by a saved plan change or Mark as handled). */
export type PaymentTaskKind = "short_payment" | "over_payment" | "convert" | "unmatched" | "expired_offer" | "card_link" | "not_due" | "check_deposit" | "plan_change_request" | "second_date" | "call_payer";
/**
 * Issue #344: opens a payment task after the claim `eventId`; an open task of the same kind on the same instalment is updated with the latest amounts instead (one open task per
 * kind and instalment). PR B: these plan tasks carry no deposit (the payment row has it, `payment_id` links it); deposit tasks are one per deposit (airwallex-deposits.ts).
 */
export function taskStatement(database: D1Database, task: { kind: PaymentTaskKind; submissionId: string; seq: number; paymentId?: string | null; currency: string; amountMinor: number; eurMinor: number | null; dueMinor: number; at: string; depositId?: string | null }, eventId: string) {
  return database.prepare(`INSERT INTO payment_tasks(id, kind, submission_id, seq, deposit_id, payment_id, currency, amount_minor, eur_minor, due_minor, status, created_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,'open',? WHERE EXISTS (SELECT 1 FROM plan_events WHERE id = ?)
      ON CONFLICT(kind, submission_id, seq) WHERE status = 'open' AND submission_id IS NOT NULL AND deposit_id IS NULL
      DO UPDATE SET payment_id = excluded.payment_id, currency = excluded.currency, amount_minor = excluded.amount_minor, eur_minor = excluded.eur_minor, due_minor = excluded.due_minor`)
    .bind(crypto.randomUUID(), task.kind, task.submissionId, task.seq, null, task.paymentId ?? null, task.currency, task.amountMinor, task.eurMinor, task.dueMinor, task.at, eventId);
}

/**
 * Issue #363 (R2 §5.1, decision Q1): a convert task for money in another currency that staff recorded as landed in Revolut, after the claim `eventId`. One open convert task per
 * instalment: a second Revolut part in the same currency adds to it. `eur_minor` is the EUR value counted at the locked rate; the task asks for the EUR amount Revolut gave.
 */
function revolutConvertStatements(database: D1Database, task: { submissionId: string; seq: number; paymentId: string; currency: string; amountMinor: number; eurMinor: number; dueMinor: number; at: string; actor: string }, eventId: string) {
  const claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
  return [
    database.prepare(`INSERT INTO payment_tasks(id, kind, submission_id, seq, deposit_id, payment_id, currency, amount_minor, eur_minor, due_minor, status, created_at)
        SELECT ?,'convert',?,?,NULL,?,?,?,?,?,'open',? WHERE ${claimed}
        ON CONFLICT(kind, submission_id, seq) WHERE status = 'open' AND submission_id IS NOT NULL AND deposit_id IS NULL
        DO UPDATE SET payment_id = excluded.payment_id, amount_minor = payment_tasks.amount_minor + excluded.amount_minor, eur_minor = payment_tasks.eur_minor + excluded.eur_minor
        WHERE payment_tasks.currency = excluded.currency`)
      .bind(crypto.randomUUID(), task.submissionId, task.seq, task.paymentId, task.currency, task.amountMinor, task.eurMinor, task.dueMinor, task.at, eventId),
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'payment_task_opened',?,? WHERE ${claimed}`)
      .bind(crypto.randomUUID(), task.submissionId, task.at, task.actor, JSON.stringify({ task: "convert", seq: task.seq, receivedIn: "revolut", received: moneyMinor(task.amountMinor, task.currency),
        summary: `${moneyMinor(task.amountMinor, task.currency)} landed in Revolut. Convert task open: convert it, then enter the EUR amount.` }), eventId),
  ];
}

type DueDateBody = Extract<PlanActionBody, { action: "approve_due_date" | "decline_due_date" }>;
/**
 * Issue #186: a funds reviewer answers the player's open "Need a different date?" request. Decline keeps the date and gives the player the reason. Approve (a plain split at Funds
 * received, the second payment not recorded in full) moves `split_due_date` to the requested date, clears the second-payment reminder and overdue stamps (the reminder keys hold
 * the date, so the new date gets its own) and writes `instalment_due_set` (the seam for #187). The evidence row is the claim; every other write checks it.
 */
async function dueDateAction(deps: FlowDeps, plan: PlanRow, body: DueDateBody, ctx: LinkCtx): Promise<Response> {
  const database = deps.database, id = plan.submission_id, eventId = crypto.randomUUID(), { actor, at, claimed } = ctx;
  const request = await database.prepare("SELECT id, requested_on, current_on FROM due_date_requests WHERE id = ? AND submission_id = ? AND status = 'open'").bind(body.requestId, id)
    .first<{ id: string; requested_on: string; current_on: string | null }>();
  if (!request) return ctx.stale();
  const open = "EXISTS (SELECT 1 FROM due_date_requests WHERE id = ? AND submission_id = ? AND status = 'open')";
  const notify = (title: string, text: string) => plan.player_account_id ? [database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) SELECT ?,?,?,?,?,?,? WHERE ${claimed}`)
    .bind(crypto.randomUUID(), plan.player_account_id, "payment_due_date", title, text, "/player/payment", at, eventId)] : [];
  if (body.action === "decline_due_date") {
    const results = await database.batch([
      ctx.claimEvent(eventId, "due_date_change_declined", { requestId: request.id, requestedOn: request.requested_on, reason: body.reason }, open, [request.id, id]),
      database.prepare(`UPDATE due_date_requests SET status = 'declined', acted_by = ?, acted_at = ?, decline_reason = ? WHERE id = ? AND status = 'open' AND ${claimed}`).bind(actor, at, body.reason, request.id, eventId),
      ...notify("We could not change your payment date", body.reason),
    ]);
    if (results[0].meta.changes !== 1) return ctx.stale();
    return ctx.done();
  }
  const second = await secondPayment(database, plan);
  if (!second || second.recordedAt || scheduleOf(plan)) return json({ error: "The second payment is recorded in full or not payable, so its date cannot change." }, 409);
  const results = await database.batch([
    ctx.claimEvent(eventId, "due_date_change_approved", { requestId: request.id, from: second.dueOn, dueOn: request.requested_on },
      `${open} AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'funds_received' AND flow_version = 2)
      AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND schedule_json IS NULL AND next_seq = 2 AND ${recordedSql(2)} < ${nextDueSql("payment_plans")})`, [request.id, id, id, id, id]),
    database.prepare(`UPDATE due_date_requests SET status = 'approved', acted_by = ?, acted_at = ? WHERE id = ? AND status = 'open' AND ${claimed}`).bind(actor, at, request.id, eventId),
    database.prepare(`UPDATE payment_plans SET split_due_date = ?, second_reminder_7d_at = NULL, second_reminder_2d_at = NULL, second_reminder_due_at = NULL, overdue_flag_at = NULL, overdue_cleared_at = NULL,
        updated_at = ? WHERE submission_id = ? AND ${claimed}`).bind(request.requested_on, at, id, eventId),
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'instalment_due_set',?,? WHERE ${claimed}`)
      .bind(crypto.randomUUID(), id, at, actor, JSON.stringify({ seq: 2, of: 2, amount: euro(second.amountMinor), dueOn: request.requested_on, source: "change_approved" }), eventId),
    dateSetStatement(database, id, at, claimed, eventId),
    dateTasksStatement(database, id, actor, at, claimed, eventId),
    // Issue #599: the date moved, so the late-payment flags of the old date (day after, 28 days) are stale; the new date raises its own.
    database.prepare(`UPDATE admin_flags SET resolved_at = ?, resolved_by = 'system' WHERE submission_id = ? AND resolved_at IS NULL AND kind IN ('second_payment_overdue', 'payment_28_days_overdue')
      AND (${startsWithSql("once_key")} OR ${startsWithSql("once_key")}) AND ${claimed}`).bind(at, id, `second_payment_overdue:${id}:`, `payment_28_days_overdue:${id}:`, eventId),
    ...notify("Your payment date changed", `Your second payment is now due on ${playerDate(request.requested_on)}.`),
  ]);
  if (results[0].meta.changes !== 1) return ctx.stale();
  return ctx.done();
}

/** Issue #758: a new date ends the follow-up tasks of the old one: the date to agree, and the call about reminders that ran out. */
const dateTasksStatement = (database: D1Database, id: string, actor: string, at: string, claimed: string, eventId: string) => database.prepare(`UPDATE payment_tasks SET status = 'done', outcome = 'date_set', done_by = ?, done_at = ?
  WHERE submission_id = ? AND kind IN ('second_date', 'call_payer') AND status = 'open' AND ${claimed}`).bind(actor, at, id, eventId);
/** Issue #758: a date a funds reviewer set (`set_second_date`, or an approved date change) opens the payment card at once. */
const dateSetStatement = (database: D1Database, id: string, at: string, claimed: string, eventId: string) => database.prepare(`INSERT INTO payment_plan_extras(submission_id, second_date_set_at) SELECT ?, ? WHERE ${claimed}
  ON CONFLICT(submission_id) DO UPDATE SET second_date_set_at = excluded.second_date_set_at`).bind(id, at, eventId);

/**
 * Issue #758: a funds reviewer sets the second payment date agreed with the payer, with the reason. A stored date wins over the 6-week rule
 * (`secondDueOn`); it opens the payment card and the normal reminders go out before it. A plain split at Funds received whose second payment is not recorded in full.
 */
async function setSecondDate(deps: FlowDeps, plan: PlanRow, body: Extract<PlanActionBody, { action: "set_second_date" }>, ctx: LinkCtx): Promise<Response> {
  const database = deps.database, id = plan.submission_id, eventId = crypto.randomUUID(), { actor, at, claimed } = ctx;
  const second = await secondPayment(database, plan);
  if (!second || second.recordedAt || scheduleOf(plan)) return json({ error: "A date can be set only while a split's second payment is owed." }, 409);
  const today = todayIn(secondZone(plan, deps.zone), Date.parse(at)), outside = "Choose a date after today, within a year.";
  if (body.date <= today || body.date > addDays(today, 365)) return json({ error: outside, fields: { date: outside } }, 400);
  const results = await database.batch([
    ctx.claimEvent(eventId, "second_date_set", { from: second.dueOn, dueOn: body.date, reason: body.reason, summary: `Second payment due ${playerDate(body.date)}. Reason: ${body.reason}` },
      `EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'funds_received' AND flow_version = 2)
      AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND schedule_json IS NULL AND next_seq = 2 AND ${recordedSql(2)} < ${nextDueSql("payment_plans")})`, [id, id, id]),
    database.prepare(`UPDATE payment_plans SET split_due_date = ?, second_reminder_7d_at = NULL, second_reminder_2d_at = NULL, second_reminder_due_at = NULL, overdue_flag_at = NULL, overdue_cleared_at = NULL,
        updated_at = ? WHERE submission_id = ? AND ${claimed}`).bind(body.date, at, id, eventId),
    dateSetStatement(database, id, at, claimed, eventId),
    // The player's open request is answered by this date: closed as replaced, so it cannot be approved over it. The notice below is the only one.
    database.prepare(`UPDATE due_date_requests SET status = 'declined', replaced_at = ?, acted_by = ?, acted_at = ? WHERE submission_id = ? AND status = 'open' AND ${claimed}`)
      .bind(at, actor, at, id, eventId),
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'instalment_due_set',?,? WHERE ${claimed}`)
      .bind(crypto.randomUUID(), id, at, actor, JSON.stringify({ seq: 2, of: 2, amount: euro(second.amountMinor), dueOn: body.date, source: "staff_set" }), eventId),
    database.prepare(`UPDATE admin_flags SET resolved_at = ?, resolved_by = 'system' WHERE submission_id = ? AND resolved_at IS NULL AND kind IN ('second_payment_overdue', 'payment_28_days_overdue')
      AND (${startsWithSql("once_key")} OR ${startsWithSql("once_key")}) AND ${claimed}`).bind(at, id, `second_payment_overdue:${id}:`, `payment_28_days_overdue:${id}:`, eventId),
    dateTasksStatement(database, id, actor, at, claimed, eventId),
    ...(plan.player_account_id ? [database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) SELECT ?,?,?,?,?,?,? WHERE ${claimed}`)
      .bind(crypto.randomUUID(), plan.player_account_id, "payment_due_date", "Your second payment date is set", `Your second payment is due on ${playerDate(body.date)}.`, "/player/payment", at, eventId)] : []),
  ]);
  if (results[0].meta.changes !== 1) return ctx.stale();
  return ctx.done();
}

/** Issue #758: a funds reviewer turns a split's second payment reminders off (or on again) for this player. */
async function setSecondReminders(deps: FlowDeps, plan: PlanRow, body: Extract<PlanActionBody, { action: "second_reminders" }>, ctx: LinkCtx): Promise<Response> {
  const database = deps.database, id = plan.submission_id, eventId = crypto.randomUUID(), { at, claimed } = ctx;
  const second = await secondPayment(database, plan);
  if (!second || scheduleOf(plan)) return json({ error: "These reminders belong to a split's second payment only." }, 409);
  const results = await database.batch([
    ctx.claimEvent(eventId, body.on ? "second_reminders_on" : "second_reminders_off", { summary: `Second payment reminders turned ${body.on ? "on" : "off"}.` },
      `COALESCE((SELECT second_reminders_off_at FROM payment_plan_extras WHERE submission_id = ?), '') ${body.on ? "<>" : "="} ''`, [id]),
    database.prepare(`INSERT INTO payment_plan_extras(submission_id, second_reminders_off_at) SELECT ?, ? WHERE ${claimed}
        ON CONFLICT(submission_id) DO UPDATE SET second_reminders_off_at = excluded.second_reminders_off_at`).bind(id, body.on ? null : at, eventId),
  ]);
  if (results[0].meta.changes !== 1) return ctx.stale();
  return ctx.done();
}

/**
 * POST /api/player/payment/due-date ({ date, reason }): "Need a different date?" (issue #186). A plain split at Funds received whose second payment is not recorded in full, one
 * open request at a time. The date is after today (the offer's zone) and within a year, and not the current date. The request and its event go in one batch; the funds reviewers
 * get a flag email and an in-app notice after the save.
 */
export async function requestDueDate(request: Request, deps: FlowDeps, user: PlayerSession | null): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || !can(user, "player.self")) return json({ error: "Sign in required." }, 401);
    const plan = await playerPlan(deps.database, user.id);
    if (!plan) return json({ error: "No payment is waiting for you." }, 404);
    const parsed = dueDateRequestSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) { const key = issue.path.join("."); if (key && !(key in fields)) fields[key] = issue.message; }
      return json({ error: Object.values(fields)[0] ?? "Check the form and try again.", fields }, 400);
    }
    const second = await secondPayment(deps.database, plan), nowMs = (deps.now ?? Date.now)(), today = todayIn(secondZone(plan, deps.zone), nowMs);
    if (!second || second.recordedAt || scheduleOf(plan) || !second.dueOn) return json({ error: "Your second payment date cannot be changed now." }, 409);
    const { date, reason } = parsed.data;
    if (date <= today || date > addDays(today, 365)) return json({ error: "Choose a date after today, within a year.", fields: { date: "Choose a date after today, within a year." } }, 400);
    if (date === second.dueOn) return json({ error: "That is already your due date.", fields: { date: "That is already your due date." } }, 400);
    const database = deps.database, requestId = (deps.newId ?? (() => crypto.randomUUID()))(), at = iso(nowMs);
    let added = false;
    try {
      const results = await database.batch([
        database.prepare(`INSERT INTO due_date_requests(id, submission_id, seq, requested_on, current_on, reason, requested_at, requested_by) SELECT ?,?,2,?,?,?,?,?
          WHERE NOT EXISTS (SELECT 1 FROM due_date_requests WHERE submission_id = ? AND status = 'open')
          AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'funds_received' AND flow_version = 2)`)
          .bind(requestId, plan.submission_id, date, second.dueOn, reason, at, actorIdOf(user), plan.submission_id, plan.submission_id),
        database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM due_date_requests WHERE id = ?)")
          .bind(crypto.randomUUID(), plan.submission_id, at, "due_date_change_requested", actorIdOf(user), JSON.stringify({ requestId, from: second.dueOn, requestedOn: date, reason }), requestId),
      ]);
      added = results[0].meta.changes === 1;
    } catch { added = false; }
    if (!added) return json({ error: "You already asked for a different date. We'll answer soon." }, 409);
    await later(deps, alertReviewers(deps, plan, "due_date", reason));
    return json({ ok: true });
  } catch { log("payment_due_date_request_failed"); return json({ error: "Your request could not be sent. Try again later." }, 500); }
}

/**
 * POST /api/player/payment/upgrade: issue #226 let the player add window 2 before paying. Issue #359 (R2 §1, acceptance criterion 5): the player cannot change their own plan
 * (program, windows, payment option or price), so it answers 403 and writes nothing. Staff change the plan (server/plan-change.ts) on the player's request (plan-change-request.ts).
 */
export async function refusePlayerUpgrade(request: Request): Promise<Response> {
  void request;
  return json({ error: PLAYER_PLAN_CHANGE_REFUSED }, 403);
}

type CardBody = Extract<PlanActionBody, { action: "approve_card" | "decline_card" | "contact_first" | "invoice_cancelled" | "return_to_bank" }>;
/**
 * The funds reviewer's card actions (plan 2, item 7).
 * - Approve: the Shopify invoice link the admin made by hand; Card link sent; the player sees the link (screen, email, in-app). Evidence: card_approved and invoice_sent with the time.
 * - Decline: the reason goes to the player; Awaiting payment; the split comes back.
 * - Contact first: stays Card requested; stamps the first action (meets the 12-hour target).
 * - Invoice cancelled: in Card link sent, records the unpaid Shopify invoice as cancelled.
 * - Return to bank transfer: Awaiting payment, the split back, the link removed. In Card link sent only after Invoice cancelled, and never once a card payment is recorded.
 *
 * Concurrency (review item 3): the first statement of each batch is the claim. It updates the open request only while the registration still has the status and the version this
 * page read, and writes a random `claim_id`. Every other statement of the batch (the status, the split, the events) checks that `claim_id`, so of two actions at the same time
 * the losing one changes nothing. Every card action moves the version, so a page opened before any of them is stale.
 */
async function cardAction(deps: FlowDeps, plan: PlanRow, body: CardBody, ctx: { actor: string; at: string; stale: () => Response; done: () => Response }): Promise<Response> {
  const database = deps.database, id = plan.submission_id, { actor, at } = ctx;
  const card = await openCard(database, id);
  if (!card) return ctx.stale();
  const claimId = crypto.randomUUID(), claimed = "EXISTS (SELECT 1 FROM card_requests WHERE id = ? AND claim_id = ?)";
  const unchanged = "EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = ? AND version = ? AND flow_version = 2)";
  /** The claim: the request's change, only while the registration is as read. */
  const claim = (set: string, binds: unknown[], where = "", whereBinds: unknown[] = []) => database.prepare(`UPDATE card_requests SET ${set}, claim_id = ? WHERE id = ? AND closed_at IS NULL${where} AND ${unchanged}`)
    .bind(...binds, claimId, card.id, ...whereBinds, id, plan.status, plan.version);
  const act = (action: string, setMore = "", binds: unknown[] = [], where = "", whereBinds: unknown[] = []) =>
    claim(`action = ?, acted_at = ?, acted_by = ?, first_action_at = COALESCE(first_action_at, ?)${setMore}`, [action, at, actor, at, ...binds], where, whereBinds);
  const toStatus = (to: string) => database.prepare(`UPDATE onboarding_submissions SET status = ?, version = version + 1, updated_at = ? WHERE id = ? AND status = ? AND version = ? AND flow_version = 2 AND ${claimed}`)
    .bind(to, at, id, plan.status, plan.version, card.id, claimId);
  const restore = () => database.prepare(`UPDATE payment_plans SET paid_in_full_card = 0, split_saved_json = NULL, updated_at = ? WHERE submission_id = ? AND ${claimed}`).bind(at, id, card.id, claimId);
  // Evidence only when this click made the change (a second click, a stale page or a losing concurrent action writes nothing).
  const cardEvent = (kind: string, detail: Record<string, unknown>) => database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE ${claimed}`)
    .bind(crypto.randomUUID(), id, at, kind, actor, JSON.stringify({ requestId: card.id, ...detail }), card.id, claimId);
  const notify = (title: string, text: string) => plan.player_account_id ? database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), plan.player_account_id, "payment_card", title, text, "/player/payment", at).run().then(() => undefined, () => log("payment_notice_failed")) : Promise.resolve();
  const toPlayer = async (mail: Mail, template: string) => { await sendLogged(deps, id, "player", mail, template); if (payerIsSeparate(plan)) await sendLogged(deps, id, "payer", { ...mail, to: plan.payer_email }, `${template}_copy`); };
  const run = async (statements: D1PreparedStatement[]) => { const results = await database.batch(statements); return results[0].meta.changes === 1 && results[1].meta.changes === 1; };

  if (body.action === "approve_card") {
    const next = nextPlanStatus(plan.status, "approve_card");
    if (!next) return ctx.stale();
    const bankPart = "EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND method = 'bank_transfer' AND recorded_at IS NOT NULL AND rejected_at IS NULL)";
    if (await database.prepare(`SELECT 1 WHERE ${bankPart}`).bind(id).first()) return json({ error: "A bank transfer is recorded for this player. Decline the card request; the rest is paid by bank transfer." }, 409);
    const done = await run([
      act("approved", ", invoice_url = ?, invoice_sent_at = ?, invoice_cancelled_at = NULL", [body.invoiceUrl, at], ` AND NOT ${bankPart}`, [id]),
      toStatus(next),
      cardEvent("card_approved", {}),
      cardEvent("invoice_sent", { by: "hand", sentAt: at, price: euro(fullPriceMinor(plan)) }),
    ]);
    if (!done) return ctx.stale();
    await later(deps, (async () => {
      await toPlayer(cardLinkMail({ to: plan.player_email, playerName: nameOf(plan), price: euro(fullPriceMinor(plan)), invoiceUrl: body.invoiceUrl, baseUrl: deps.baseUrl, requested: false, covers: "program", program: packageLabel(plan.package) }), "card_link");
      await notify("Your card payment link is ready", "Open your payment screen to pay by card.");
    })());
    return ctx.done();
  }
  if (body.action === "decline_card") {
    const next = nextPlanStatus(plan.status, "decline_card");
    if (!next) return ctx.stale();
    // Issue #361: the request keeps the sentence the player was told (their payment screen shows it); the reason key and the team's note go to the event log only.
    const told = cardDeclineSentence(body.reason), note = body.note ? body.note : undefined;
    const done = await run([
      act("declined", ", decline_reason = ?, closed_at = ?", [told, at]),
      toStatus(next), restore(),
      cardEvent("card_declined", { reason: body.reason, ...(note ? { note } : {}), splitRestored: plan.payment_option === "split" }),
    ]);
    if (!done) return ctx.stale();
    await later(deps, (async () => {
      await toPlayer(cardDeclinedMail({ to: plan.player_email, playerName: nameOf(plan), reason: body.reason, baseUrl: deps.baseUrl }), "card_declined");
      await notify("About your card payment request", told);
    })());
    return ctx.done();
  }
  if (body.action === "contact_first") {
    if (plan.status !== "card_requested") return ctx.stale();
    const done = await run([act("contact_first"), toStatus(plan.status), cardEvent("card_contact_first", {})]);
    if (!done) return ctx.stale();
    return ctx.done();
  }
  if (body.action === "invoice_cancelled") {
    if (plan.status !== "card_link_sent") return ctx.stale();
    const done = await run([
      claim("invoice_cancelled_at = ?", [at], " AND invoice_url IS NOT NULL AND invoice_cancelled_at IS NULL"),
      toStatus(plan.status), cardEvent("invoice_cancelled", {}),
    ]);
    if (!done) return ctx.stale();
    return ctx.done();
  }
  // return_to_bank
  const next = nextPlanStatus(plan.status, "return_to_bank");
  if (!next) return ctx.stale();
  if (plan.status === "card_link_sent" && !card.invoice_cancelled_at)
    return json({ error: "Cancel the unpaid Shopify invoice first, then record Invoice cancelled. The player can be returned to bank transfer after that." }, 409);
  // Review item 5: a recorded card payment means the player paid by card; returning them would leave the payment stranded. Tick Funds received instead (or reject the record first).
  const cardPaid = "EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND method = 'card' AND recorded_at IS NOT NULL AND rejected_at IS NULL)";
  if (await database.prepare(`SELECT 1 WHERE ${cardPaid}`).bind(id).first())
    return json({ error: "A card payment is recorded for this player. Tick Funds received instead of returning them to bank transfer." }, 409);
  const done = await run([
    act("returned", ", invoice_url = NULL, closed_at = ?", [at], `${plan.status === "card_link_sent" ? " AND invoice_cancelled_at IS NOT NULL" : ""} AND NOT ${cardPaid}`, [id]),
    toStatus(next), restore(),
    cardEvent("card_returned", { from: plan.status, splitRestored: plan.payment_option === "split" }),
  ]);
  if (!done) return ctx.stale();
  await later(deps, (async () => {
    await toPlayer(cardReturnedMail({ to: plan.player_email, playerName: nameOf(plan), baseUrl: deps.baseUrl }), "card_returned");
    await notify("Pay by bank transfer", "Your bank transfer payment screen is open again.");
  })());
  return ctx.done();
}

type LinkCtx = {
  actor: string; at: string; stale: () => Response; done: () => Response;
  claimEvent: (eventId: string, kind: string, detail: Record<string, unknown>, where: string, binds: unknown[]) => D1PreparedStatement; claimed: string;
};
/** The player (and a separate payer) by email, and an in-app notice; for the card link mails. Never throws. */
async function tellPlayer(deps: FlowDeps, plan: PlanRow, mail: Mail, template: string, notice: { title: string; text: string }, at: string) {
  await sendLogged(deps, plan.submission_id, "player", mail, template);
  if (payerIsSeparate(plan)) await sendLogged(deps, plan.submission_id, "payer", { ...mail, to: plan.payer_email }, `${template}_copy`);
  if (plan.player_account_id) await deps.database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), plan.player_account_id, "payment_card", notice.title, notice.text, "/player/payment", at).run().catch(() => log("payment_notice_failed"));
}

/**
 * Issue #180: a funds reviewer issues one card payment link without a player request: the Shopify invoice they made by hand, at the full price (issue #596: the same as a bank transfer),
 * full payment only (a split is kept in `split_saved_json` and comes back on a return to bank transfer), with the reason. Only while Awaiting payment with nothing paid or waiting
 * and no open card link or card request. The plan moves to Card link sent, where the player sees the link and pays it; the event `card_link_issued` keeps who, why and the price.
 * The evidence row is the claim (it goes in only while the state read holds); every other write checks it.
 */
async function issueCardLink(deps: FlowDeps, plan: PlanRow, body: Extract<PlanActionBody, { action: "issue_card_link" }>, ctx: LinkCtx): Promise<Response> {
  const database = deps.database, id = plan.submission_id, { actor, at, claimed } = ctx;
  if (plan.status !== "awaiting_payment") return json({ error: "A card link can be issued only while the player is Awaiting payment." }, 409);
  const price = fullPriceMinor(plan), linkId = crypto.randomUUID(), eventId = crypto.randomUUID();
  const split = plan.payment_option === "split" && plan.paid_in_full_card !== 1;
  const saved = split ? JSON.stringify({ firstMinor: plan.split_first_minor, secondMinor: plan.split_second_minor, dueDate: plan.split_due_date }) : null;
  const where = `EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'awaiting_payment' AND version = ? AND flow_version = 2)
    AND NOT EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND rejected_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM card_links WHERE submission_id = ? AND closed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM card_requests WHERE submission_id = ? AND closed_at IS NULL)`;
  const results = await database.batch([
    ctx.claimEvent(eventId, "card_link_issued", { linkId, by: actor, reason: body.reason, price: euro(price), switchedToPayInFull: split }, where, [id, plan.version, id, id, id]),
    database.prepare(`INSERT INTO card_links(id, submission_id, invoice_url, price_minor, reason, issued_by, issued_at) SELECT ?,?,?,?,?,?,? WHERE ${claimed}`).bind(linkId, id, body.invoiceUrl, price, body.reason, actor, at, eventId),
    database.prepare(`UPDATE payment_plans SET paid_in_full_card = 1, split_saved_json = ?, updated_at = ? WHERE submission_id = ? AND ${claimed}`).bind(saved, at, id, eventId),
    database.prepare(`UPDATE onboarding_submissions SET status = 'card_link_sent', version = version + 1, updated_at = ? WHERE id = ? AND status = 'awaiting_payment' AND flow_version = 2 AND ${claimed}`).bind(at, id, eventId),
  ]);
  if (results[0].meta.changes !== 1) return json({ error: "A card link cannot be issued now: a payment or a card link is already open, or the registration changed. Reload and check." }, 409);
  await later(deps, tellPlayer(deps, plan, cardLinkMail({ to: plan.player_email, playerName: nameOf(plan), price: euro(price), invoiceUrl: body.invoiceUrl, baseUrl: deps.baseUrl, requested: false, covers: "program", program: packageLabel(plan.package) }), "card_link",
    { title: "Your card payment link is ready", text: "Open your payment screen to pay by card." }, at));
  return ctx.done();
}

/**
 * Issue #180: Invoice cancelled and Return to bank transfer for a staff-issued card link (Card link sent). As for a card request: a return needs the invoice cancelled first and no
 * card payment recorded; it closes the link, restores the split and the bank transfer price, and tells the player.
 */
async function cardLinkAction(deps: FlowDeps, plan: PlanRow, body: Extract<PlanActionBody, { action: "invoice_cancelled" | "return_to_bank" }>, ctx: LinkCtx): Promise<Response> {
  const database = deps.database, id = plan.submission_id, { at, claimed } = ctx;
  const link = await openCardLink(database, id);
  if (!link || plan.status !== "card_link_sent") return ctx.stale();
  const eventId = crypto.randomUUID(), unchanged = "EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'card_link_sent' AND version = ? AND flow_version = 2)";
  const bump = database.prepare(`UPDATE onboarding_submissions SET version = version + 1, updated_at = ? WHERE id = ? AND ${claimed}`).bind(at, id, eventId);
  if (body.action === "invoice_cancelled") {
    const results = await database.batch([
      ctx.claimEvent(eventId, "invoice_cancelled", { linkId: link.id }, `${unchanged} AND EXISTS (SELECT 1 FROM card_links WHERE id = ? AND closed_at IS NULL AND cancelled_at IS NULL)`, [id, plan.version, link.id]),
      database.prepare(`UPDATE card_links SET cancelled_at = ? WHERE id = ? AND ${claimed}`).bind(at, link.id, eventId), bump,
    ]);
    return results[0].meta.changes === 1 ? ctx.done() : ctx.stale();
  }
  if (!link.cancelled_at) return json({ error: "Cancel the unpaid Shopify invoice first, then record Invoice cancelled. The player can be returned to bank transfer after that." }, 409);
  const cardPaid = "EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND method = 'card' AND recorded_at IS NOT NULL AND rejected_at IS NULL)";
  if (await database.prepare(`SELECT 1 WHERE ${cardPaid}`).bind(id).first())
    return json({ error: "A card payment is recorded for this player. Tick Funds received instead of returning them to bank transfer." }, 409);
  const results = await database.batch([
    ctx.claimEvent(eventId, "card_returned", { linkId: link.id, from: plan.status, splitRestored: plan.payment_option === "split" },
      `${unchanged} AND EXISTS (SELECT 1 FROM card_links WHERE id = ? AND closed_at IS NULL AND cancelled_at IS NOT NULL) AND NOT ${cardPaid}`, [id, plan.version, link.id, id]),
    database.prepare(`UPDATE card_links SET closed_at = ? WHERE id = ? AND ${claimed}`).bind(at, link.id, eventId),
    database.prepare(`UPDATE payment_plans SET paid_in_full_card = 0, split_saved_json = NULL, updated_at = ? WHERE submission_id = ? AND ${claimed}`).bind(at, id, eventId),
    database.prepare(`UPDATE onboarding_submissions SET status = 'awaiting_payment', version = version + 1, updated_at = ? WHERE id = ? AND status = 'card_link_sent' AND ${claimed}`).bind(at, id, eventId),
  ]);
  if (results[0].meta.changes !== 1) return ctx.stale();
  await later(deps, tellPlayer(deps, plan, cardReturnedMail({ to: plan.player_email, playerName: nameOf(plan), baseUrl: deps.baseUrl }), "card_returned",
    { title: "Pay by bank transfer", text: "Your bank transfer payment screen is open again." }, at));
  return ctx.done();
}

/**
 * "You're in" and the Welcome Pack (items 2, 11), once per recipient and channel. Review round 3, item 3: each delivery is a step (`welcome:<step>:<submission>`, `sendSteps`);
 * `welcome_sent_at` is stamped only by a statement that checks every step completed. A failed step is released and the scheduled job (`welcomes`) retries the plan, sending
 * only what is not yet completed. Never throws. True when the welcome is complete.
 */
export async function welcome(deps: FlowDeps, submissionId: string): Promise<boolean> {
  return (await welcomeDelivery(deps, submissionId)) === "done";
}

/**
 * `welcome` with the reason (round 7, item 4): "failed_no_contact" only when the WhatsApp request finding no GHL contact was the sole failed step. Issue #307: "failed_pack_wait"
 * only when the sole failures were emails waiting for an unreadable Welcome Pack (the job does not count that try).
 *
 * Issue #307 (plan 0114): the uploaded Welcome Pack (welcome-pack.ts), read when the step runs, is ATTACHED to the player's and the parent's emails as
 * FUTXPERFORM-Welcome-Pack.pdf, at most once per recipient (`welcome_pack_sends`, partial unique index). The payer's copy and the WhatsApp request carry no pack and no link.
 * No version uploaded: the emails go without it at once (decision D2). A version whose file cannot be read: the emails wait for the job's retries until 60 minutes after Funds
 * received, then go without it. Either way a `missing` row per recipient, a `welcome_pack_missing` event and a notice to the admins (decision D3). The welcome-pdf Worker's
 * /generate is no longer called here (decision D1).
 */
export async function welcomeDelivery(deps: FlowDeps, submissionId: string, options: { giveUpWhatsapp?: WhatsappGiveUp } = {}): Promise<"done" | "failed" | "failed_no_contact" | "failed_pack_wait" | "failed_whatsapp"> {
  try {
    const nowMs = (deps.now ?? Date.now)(), at = iso(nowMs), database = deps.database;
    const plan = await loadPlan(database, submissionId);
    if (!plan || !plan.funds_received_at) return "failed";
    // Issue #307: the second payment of a split plan sends nothing (the stamp is set at the first Funds received).
    if (plan.welcome_sent_at) return "failed";
    const name = nameOf(plan), steps = sendSteps(database, "welcome", submissionId, nowMs), waitOver = packWaitOver(plan.funds_received_at, nowMs);
    // The pack is read once per attempt, only when a step that carries it is still open.
    let pack: PackState | undefined;
    const currentPack = async () => (pack ??= await readCurrentPack(deps));
    let missing = false;
    const packStep = async (recipient: "player" | "parent", mail: (attached: boolean) => Mail, template: string): Promise<boolean | "pack_wait"> => {
      const result = await sendWithPack(deps, { submissionId, recipient, kind: "welcome", pack: await currentPack(), waitOver },
        attachments => sendLoggedResult(deps, submissionId, recipient, { ...mail(attachments.length > 0), ...(attachments.length ? { attachments } : {}) }, template));
      if (result === "wait") { log("payment_welcome_pack_wait"); return "pack_wait"; }
      if (result.missing) missing = true;
      return result.ok;
    };
    await steps.run("youre_in", () => packStep("player", attached => youreInMail({ to: plan.player_email, playerName: name, copy: false, baseUrl: deps.baseUrl, packAttached: attached, program: packageLabel(plan.package), reference: plan.reference }), "youre_in"));
    // Plan 0109, Gap 7 (J10): the parent's own "You're in", its own step: a failed send retries the parent only. When the payer is the parent, that address gets one email, the parent's.
    const parent = plan.parent_account_id ? await database.prepare("SELECT email FROM account WHERE id = ? AND role = 'parent' AND status <> 'disabled'").bind(plan.parent_account_id).first<{ email: string }>() : null;
    const payerIsParent = !!parent && parent.email.trim().toLowerCase() === plan.payer_email.trim().toLowerCase();
    if (parent) await steps.run("youre_in_parent", () => packStep("parent", attached => youreInMail({ to: parent.email, playerName: name, copy: false, parent: true, packAttached: attached, baseUrl: deps.baseUrl, program: packageLabel(plan.package) }), "youre_in_parent"));
    if (payerIsSeparate(plan) && !payerIsParent) await steps.run("youre_in_copy", async () => await sendLoggedResult(deps, submissionId, "payer", youreInMail({ to: plan.payer_email, playerName: name, copy: true, baseUrl: deps.baseUrl, program: packageLabel(plan.package), reference: plan.reference }), "youre_in_copy") !== "failed");
    if (missing || await database.prepare("SELECT 1 FROM welcome_pack_sends WHERE submission_id = ? AND status = 'missing' AND kind = 'welcome'").bind(submissionId).first())
      await steps.run("pack_missing", async () => { await packMissingAlert(deps, submissionId, name); return true; });
    // Issue #307: the WhatsApp request carries no Welcome Pack link. Issue #155, item 4 (J9): it goes only after the player's "You're in" email went, and links to /player/home
    // (decision D1: a signed-out player signs in and lands there; Home opens step 1 on first sight).
    await steps.run("whatsapp", async () => {
      if (options.giveUpWhatsapp) { await record(deps, submissionId, "whatsapp_given_up", { template: "youre_in", reason: options.giveUpWhatsapp }); return true; }
      return whatsappStep(await requestWhatsapp(deps, submissionId, "youre_in", { name, portalUrl: new URL("/player/home", deps.baseUrl).href }, { check: () => youreInCheck(database, submissionId) }));
    });
    if (plan.player_account_id) await steps.run("notice", async () => { await database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), plan.player_account_id, "payment_funds_received", "You're in", "We received your payment. The team starts work now.", "/player/home", at).run(); return true; });
    if (plan.player_account_id && hasSecondPayment(plan)) await steps.run("notice_second", async () => { await database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), plan.player_account_id, "payment_second", "Your second payment", "Your payment screen shows the due date and the bank details. Upload the proof there.", "/player/payment", at).run(); return true; });
    if (!steps.complete) return steps.noContactOnly ? "failed_no_contact" : steps.packWaitOnly ? "failed_pack_wait" : steps.whatsappOnly ? "failed_whatsapp" : "failed";
    const done = await database.prepare(`UPDATE payment_plans SET welcome_sent_at = ? WHERE submission_id = ? AND welcome_sent_at IS NULL AND funds_received_at IS NOT NULL AND ${steps.allDoneSql()}`).bind(at, submissionId).run();
    return done.meta.changes === 1 ? "done" : "failed";
  } catch { log("payment_welcome_failed"); return "failed"; }
}

/**
 * Issue #155, Pre-send check `youre_in`, read now: Funds received is still ticked (else `not_funded`) and the player's "You're in" email has a persisted `email_sent` event (not the
 * step's done state, which also covers a skipped email). While that email step is open the WhatsApp waits (`pending`); after a terminal skip it closes (`no_email`).
 */
async function youreInCheck(database: D1Database, submissionId: string): Promise<WhatsappCheck> {
  if (!(await database.prepare("SELECT funds_received_at FROM payment_plans WHERE submission_id = ?").bind(submissionId).first<{ funds_received_at: string | null }>())?.funds_received_at) return { skip: "not_funded" };
  const emailed = await database.prepare(`SELECT 1 FROM plan_events WHERE submission_id = ? AND kind = 'email_sent' AND json_extract(detail_json, '$.template') = 'youre_in'
    AND json_extract(detail_json, '$.recipient') = 'player'`).bind(submissionId).first();
  if (emailed) return SEND;
  const closed = await database.prepare("SELECT 1 FROM scheduled_sends WHERE key = ? AND completed_at IS NOT NULL").bind(`welcome:youre_in:${submissionId}`).first();
  return closed ? { skip: "no_email" } : { wait: "email_open" };
}

/** GET /api/approvals/[id]/plan/proof/[paymentId]: the stored proof for a funds reviewer, inline, private. */
export async function proofFile(request: Request, deps: FlowDeps, user: Parameters<typeof reviewerGate>[2], id: string, paymentId: string): Promise<Response> {
  const denial = await reviewerGate(request, deps, user);
  if (denial) return denial;
  if (!ID.test(id) || !ID.test(paymentId)) return json({ error: "Not found." }, 404);
  const row = await deps.database.prepare("SELECT file_key, file_type FROM plan_payments WHERE id = ? AND submission_id = ? AND file_key IS NOT NULL").bind(paymentId, id).first<{ file_key: string; file_type: string }>();
  if (!row || !deps.files) return json({ error: "Not found." }, 404);
  const object = await deps.files.get(row.file_key);
  if (!object) return json({ error: "Not found." }, 404);
  return new Response(object.body, { headers: { "content-type": row.file_type, "content-disposition": "inline", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox" } });
}

/**
 * Issue #225: the stored Acceptance Letter PDF. Staff: an active admin, or the closer who onboarded the player (the readers of /approvals/[id]); the player: their own plan's
 * letter only (`submissionId` from the session's account, never from the URL). 404 when no letter is stored yet.
 */
export async function letterFile(request: Request, deps: FlowDeps, user: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null, id: string | null): Promise<Response> {
  if (["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) return json({ error: "Forbidden." }, 403);
  if (!user || user.status !== "active" || user.mustChangePassword) return json({ error: "Sign in required." }, 401);
  let submissionId: string | null = null;
  // The player route (`id` null) is for players; the staff route (/api/approvals/[id]/letter) for staff only.
  if (id === null) { if (!can(user, "player.self")) return json({ error: "Forbidden." }, 403); submissionId = (await playerFlowRecord(deps.database, user.id))?.submissionId ?? null; }
  else if (ID.test(id) && (can(user, "registrations.all") || (can(user, "registrations.own") && !!(await deps.database.prepare("SELECT 1 FROM onboarding_submissions WHERE id = ? AND submitted_by_user_id = ?").bind(id, user.id).first())))) submissionId = id;
  else return json({ error: "Forbidden." }, 403);
  const letter = submissionId ? await readStoredLetter(deps.database, deps.files, submissionId).catch(() => null) : null;
  if (!letter) return json({ error: "Not found." }, 404);
  return new Response(letter.object.body, { headers: { "content-type": "application/pdf", "content-disposition": inlineDisposition(letter.fileName), "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}

/** Issue #337, PR D: the plan version whose letter is current (the newest with a stored PDF), or 1 when the plan never changed. */
export const currentLetterVersion = async (database: D1Database, submissionId: string) =>
  (await database.prepare("SELECT MAX(version) AS v FROM plan_versions WHERE submission_id = ? AND letter_key IS NOT NULL").bind(submissionId).first<{ v: number | null }>().catch(() => null))?.v ?? 1;
/** Issue #225: the player's own Player Agreement page: their letter number and issue day, whether the PDF is stored, the terms version their letter points to and their acceptance. */
export type AgreementView = { letterRef: string | null; issuedOn: string | null; letterStored: boolean; termsVersion: string; acceptedAt: string | null; acceptedVersion: string | null };
export async function agreementView(database: D1Database, accountId: string): Promise<AgreementView | null> {
  const found = await playerFlowRecord(database, accountId);
  if (!found || found.flowVersion !== 2) return null;
  const plan = await loadPlan(database, found.submissionId);
  if (!plan) return null;
  const ref = await database.prepare("SELECT year, seq FROM letter_refs WHERE submission_id = ?").bind(plan.submission_id).first<{ year: number; seq: number }>().catch(() => null);
  let termsVersion = TERMS_VERSION;
  try { termsVersion = (JSON.parse(plan.letter_snapshot_json ?? "null") as LetterSnapshot | null)?.termsVersion ?? TERMS_VERSION; } catch { /* the current version */ }
  return {
    letterRef: ref ? versionedLetterName(letterRefText(ref.year, ref.seq), await currentLetterVersion(database, plan.submission_id)) : null, issuedOn: plan.letter_issued_on, letterStored: await hasStoredLetter(database, plan.submission_id), termsVersion,
    acceptedAt: plan.terms_accepted_at, acceptedVersion: plan.terms_version,
  };
}

/* ---------- New offer expiry date (phase 3, item 6) ---------- */

/**
 * The one core of every offer expiry change (issue #185 extracted it from `setOfferExpiry`): a staff change of the date, or the reopen the scheduled job makes on the player's request.
 * Issue #175: an offer reopened after it expired takes fresh Airwallex rates (a failure changes nothing: `{ reason: "rates" }`); one still open keeps its locked rates. The player's
 * reopen takes them only for a non-EUR offer. Without a rate source (tests only), issue #180's rule: the admin's fx: settings as they are now (none set: the offer keeps what it had).
 * The evidence row is the claim (review item 4): it goes in only while the effective deadline is the one this call read (date and UTC deadline); the change checks for it.
 * A staff change clears a pending player request (the offer is open again, the player keeps their one reopen); the player's reopen stamps `reopened_at` (that one reopen is used).
 * Then the 24-hour reminder and the closer flag start again for the new deadline, the set-password links move to it (issue #172) and the player gets the in-app notice.
 */
type ExpiryChange = { date: string; time: string | null; zone: string | null; deadlineAt: string | null; actorId: string | null; trigger: "staff" | "player_request" };
async function changeExpiry(deps: FlowDeps, plan: PlanRow, nowMs: number, change: ExpiryChange): Promise<{ ok: true } | { ok: false; reason: "rates"; error: string } | { ok: false; reason: "stale" }> {
  const at = iso(nowMs), id = plan.submission_id, player = change.trigger === "player_request";
  let locked: string | null = null;
  if (deps.fx) {
    if (deadlinePassed(plan, deps.zone, nowMs) && (!player || plan.settlement_currency !== "EUR")) {
      const taken = await takeRates(deps.fx);
      if (!taken.ok) return { ok: false, reason: "rates", error: taken.error };
      // Issue #257: a reopened offer takes the fixed-price settings in force now, with the fresh rates.
      locked = JSON.stringify(await lockWithFixedPrices(deps.database, taken.locked, plan));
    }
  } else if (!player || plan.settlement_currency !== "EUR") locked = await readPaymentSettings(deps.database).then(settings => lockRates(settings.rates, at), () => null);
  const eventId = crypto.randomUUID();
  // The player's reopen holds only while the request it answers is still the one read and no reopen was made.
  const requestGuard = player ? " AND reopen_requested_at = ? AND reopened_at IS NULL" : "", requestBinds = player ? [plan.reopen_requested_at] : [];
  const detail = player ? { trigger: "player_request", deadlineAt: change.deadlineAt, zone: change.zone, from: plan.offer_expires_on, to: change.date, requestedAt: plan.reopen_requested_at, ratesLocked: !!locked }
    : { from: plan.offer_expires_on, to: change.date, fromDeadline: plan.offer_deadline_at, toDeadline: change.deadlineAt, zone: change.deadlineAt ? change.zone : null, ratesLocked: !!locked,
      ...(plan.reopen_requested_at && !plan.reopened_at ? { reopenRequestCleared: true } : {}) };
  const results = await deps.database.batch([
    deps.database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND offer_expires_on = ? AND offer_deadline_at IS ?${requestGuard})`)
      .bind(eventId, id, at, player ? "offer_reopened" : "offer_expiry_changed", change.actorId, JSON.stringify(detail), id, plan.offer_expires_on, plan.offer_deadline_at, ...requestBinds),
    deps.database.prepare(`UPDATE payment_plans SET offer_expires_on = ?, offer_expires_time = ?, offer_zone = ?, offer_deadline_at = ?, reminder_expiry_at = NULL, closer_flag_at = NULL, fx_rates_json = COALESCE(?, fx_rates_json),
        ${player ? "reopened_at = ?" : "reopen_requested_at = CASE WHEN reopened_at IS NULL THEN NULL ELSE reopen_requested_at END"}, updated_at = ?
      WHERE submission_id = ? AND offer_expires_on = ? AND offer_deadline_at IS ?${requestGuard} AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?)`)
      .bind(change.date, change.time, change.zone, change.deadlineAt, locked, ...(player ? [at] : []), at, id, plan.offer_expires_on, plan.offer_deadline_at, ...requestBinds, eventId),
  ]);
  if (results[0].meta.changes !== 1) return { ok: false, reason: "stale" };
  // Issue #172: a new deadline (a reopen) moves the player's and the parent's set-password links to it when it is later.
  const newDeadlineMs = heldEndMs(heldDateOf({ offer_expires_on: change.date, offer_deadline_at: change.deadlineAt, offer_zone: change.zone }, deps.zone));
  for (const account of [plan.player_account_id, plan.parent_account_id]) if (account) await extendInvitations(deps.database, account, newDeadlineMs).catch(() => log("invite_extend_failed"));
  // Issue #447 (R2 section 4): the player's notice reads the zone as "New York time" and the date as DD/MM/YYYY, never the IANA name or the long date.
  const until = change.deadlineAt && change.zone ? deadlineText(Date.parse(change.deadlineAt), change.zone, "zone", playerDate) : playerDate(change.date);
  if (plan.player_account_id) await deps.database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), plan.player_account_id, "payment_offer", "Your offer is open again", `Your offer is now open until ${until}.`, "/player/payment", at).run().catch(() => log("payment_notice_failed"));
  return { ok: true };
}

/** Issue #185: the wait between the player's request and the automatic reopen. The cron runs every 15 minutes, so the real wait is 25 to 40 minutes. */
export const REOPEN_DELAY_MS = 25 * 60_000;

/**
 * Issue #185, the scheduled reopen: a request at least REOPEN_DELAY_MS old reopens the offer through `changeExpiry` at the same EUR price, until `reopenDeadline` in the player's
 * zone (`playerZone`) (fresh Airwallex rates for a non-EUR offer). "reopened" when done; "rates" when the rates could not be taken (nothing changed; the job tries again on its next run);
 * "skipped" when the request is too young, gone, already answered, or the offer is open, paid or has a proof.
 */
export async function reopenOnRequest(deps: FlowDeps, id: string): Promise<"reopened" | "rates" | "skipped"> {
  const nowMs = (deps.now ?? Date.now)(), plan = await loadPlan(deps.database, id);
  if (!plan || !plan.reopen_requested_at || plan.reopened_at || !offerExpired(plan, { zone: deps.zone, nowMs })) return "skipped";
  if (nowMs < Date.parse(plan.reopen_requested_at) + REOPEN_DELAY_MS || await proofWaitingOrPaid(deps.database, id)) return "skipped";
  const zone = playerZone(plan), deadline = reopenDeadline(nowMs, zone);
  const done = await changeExpiry(deps, plan, nowMs, { date: deadline.date, time: OFFER_END_TIME, zone, deadlineAt: iso(deadline.ms), actorId: null, trigger: "player_request" });
  // Issue #337 (PR B): email 26, with the new deadline; not if the plan is paid or a proof was sent before the send (the claim re-checks it).
  if (done.ok) { await offerReopenedMails(deps, plan, { ...deadline, zone }); return "reopened"; }
  if (done.reason === "rates") { await record(deps, id, "offer_reopen_failed", { reason: "rates", requestedAt: plan.reopen_requested_at }).catch(() => log("payment_event_failed")); return "rates"; }
  return "skipped";
}
const proofWaitingOrPaid = async (database: D1Database, id: string) => !!(await database.prepare("SELECT 1 FROM plan_payments WHERE submission_id = ? AND rejected_at IS NULL").bind(id).first());
/** What the expired payment screen offers (issue #185): the request button, the pending message after a request, or "Speak with your closer" once the one reopen is used. */
export type ReopenState = "available" | "requested" | "used";
export const reopenState = (plan: Pick<PlanRow, "reopen_requested_at" | "reopened_at">): ReopenState => plan.reopened_at ? "used" : plan.reopen_requested_at ? "requested" : "available";

/**
 * POST /api/player/payment/reopen (issue #185): the signed-in player asks once to reopen their expired offer. Accepted only when the offer has expired, nothing is paid or waiting,
 * and there was no earlier request or reopen. One conditional batch records `offer_reopen_requested` (the claim) and stamps `reopen_requested_at`; a repeat or second request is 409.
 * Nothing reopens here: the scheduled job does it 25 minutes later (`reopenOnRequest`). The event is the seam for the GHL "reopened" event (#187); nothing goes to GHL here.
 */
export async function requestReopen(request: Request, deps: FlowDeps, user: PlayerSession | null): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || !can(user, "player.self")) return json({ error: "Sign in required." }, 401);
    const plan = await playerPlan(deps.database, user.id);
    if (!plan) return json({ error: "No offer is waiting for you." }, 404);
    const nowMs = (deps.now ?? Date.now)(), at = iso(nowMs), id = plan.submission_id;
    if (plan.reopen_requested_at || plan.reopened_at) return json({ error: "Your offer can be reopened only once. Speak with your closer." }, 409);
    if (!offerExpired(plan, { zone: deps.zone, nowMs }) || await proofWaitingOrPaid(deps.database, id)) return json({ error: "Your offer is not expired, so it cannot be reopened." }, 409);
    const eventId = crypto.randomUUID(), unpaid = `(SELECT status FROM onboarding_submissions WHERE id = ?) IN ('awaiting_payment', 'card_requested', 'card_link_sent')
      AND NOT EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND rejected_at IS NULL)`;
    const results = await deps.database.batch([
      deps.database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'offer_reopen_requested',?,? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ?
        AND reopen_requested_at IS NULL AND reopened_at IS NULL AND funds_received_at IS NULL AND offer_expires_on = ? AND offer_deadline_at IS ?) AND ${unpaid}`)
        .bind(eventId, id, at, actorIdOf(user), JSON.stringify({ expiresOn: plan.offer_expires_on, deadlineAt: plan.offer_deadline_at }), id, plan.offer_expires_on, plan.offer_deadline_at, id, id),
      deps.database.prepare("UPDATE payment_plans SET reopen_requested_at = ?, updated_at = ? WHERE submission_id = ? AND reopen_requested_at IS NULL AND reopened_at IS NULL AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?)")
        .bind(at, at, id, eventId),
    ]);
    if (results[0].meta.changes !== 1) return json({ error: "Your offer can be reopened only once. Speak with your closer." }, 409);
    return json({ ok: true, requestedAt: at });
  } catch { log("payment_reopen_request_failed"); return json({ error: "Your request could not be sent. Try again." }, 500); }
}


/**
 * POST /api/approvals/[id]/expiry `{ offerExpiresOn: "YYYY-MM-DD" }`: the closer who sent the setup, or an admin, sets a new expiry date for an unpaid offer (Awaiting payment, Card
 * requested, Card link sent), today or later in the business time zone. The 24-hour expiry reminder and the closer flag start again for the new date (their keys hold the date).
 * The player gets an in-app notice; the change is in the evidence log.
 */
export async function setOfferExpiry(request: Request, deps: FlowDeps, user: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null, id: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active") return json({ error: "Sign in required." }, 401);
    if (!canUseCloserDashboard(user.role) || user.mustChangePassword) return json({ error: "Only the closer or an admin can change the offer." }, 403);
    if (!ID.test(id)) return json({ error: "Registration not found." }, 404);
    const plan = await loadPlan(deps.database, id);
    if (!plan || (!can(user, "registrations.all") && plan.submitted_by_user_id !== user.id)) return json({ error: "Registration not found." }, 404);
    if (!(PAYMENT_ONLY as readonly string[]).includes(plan.status)) return json({ error: "The offer is paid. Its expiry date cannot change." }, 409);
    const body = await request.json().catch(() => null) as { offerExpiresOn?: unknown; offerExpiresTime?: unknown; offerZone?: unknown } | null;
    const nowMs = (deps.now ?? Date.now)(), today = todayIn(deps.zone, nowMs), date = typeof body?.offerExpiresOn === "string" ? body.offerExpiresOn.trim() : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || date < today) return json({ error: "Choose a new expiry date, today or later.", fields: { offerExpiresOn: "Choose a date, today or later." } }, 400);
    // Issue #152: local date, time and IANA zone, the same checks as setup. A timed plan keeps its time and zone unless new ones are sent; a date-only plan stays date-only
    // unless both are sent.
    const sentTime = typeof body?.offerExpiresTime === "string" ? body.offerExpiresTime.trim() : "", sentZone = typeof body?.offerZone === "string" ? body.offerZone.trim() : "";
    const time = sentTime || plan.offer_expires_time || "", zone = sentZone || plan.offer_zone || "";
    let deadlineAt: string | null = null;
    if (time || zone) {
      const found = zonedInstant(date, time, zone);
      if (!found.ok) {
        const message = found.reason === "gap" ? "That time does not exist on that day in this time zone (the clocks change). Choose another time."
          : found.reason === "overlap" ? "That time happens twice on that day in this time zone (the clocks change). Choose another time." : "Enter a time and choose the player's time zone.";
        return json({ error: message, fields: { offerExpiresTime: message } }, 400);
      }
      if (found.ms <= nowMs) return json({ error: "The offer must end in the future.", fields: { offerExpiresTime: "The offer must end in the future." } }, 400);
      deadlineAt = iso(found.ms);
    }
    const done = await changeExpiry(deps, plan, nowMs, { date, time: deadlineAt ? time : null, zone: deadlineAt ? zone : null, deadlineAt, actorId: user.id, trigger: "staff" });
    if (!done.ok) return done.reason === "rates" ? json({ error: done.error }, 503) : json({ error: "This registration changed since you opened it. Reload and try again." }, 409);
    return json({ ok: true, offerExpiresOn: date, offerDeadlineAt: deadlineAt });
  } catch { log("payment_expiry_failed"); return json({ error: "The new date could not be saved. Try again." }, 500); }
}

/* ---------- Evidence export (item 18) ---------- */

/** Issue #605: the evidence log's actor column (account `a`): a guardian reads "<Parent Name> (Guardian)" in every source (plan, CV and video events alike), anyone else their name. */
const ACTOR_SQL = "CASE WHEN a.role = 'parent' THEN COALESCE(NULLIF(TRIM(a.name), ''), 'Parent') || ' (Guardian)' ELSE COALESCE(a.name, '') END";
export type EvidenceRow = { at: string; source: string; kind: string; actor: string; detail: string };
/** Every in-scope event for the player, oldest first: the plan events, the approval decisions, and the CV and video approvals and player-visible messages (by the player's account and contacts). */
export async function evidenceRows(database: D1Database, id: string): Promise<EvidenceRow[] | null> {
  const plan = await loadPlan(database, id);
  if (!plan) return null;
  const account = plan.player_account_id ?? "";
  const contacts = `SELECT contact_id FROM player_cvs WHERE player_account_id = ?1 UNION SELECT contact_id FROM player_account_contacts WHERE account_id = ?1 UNION SELECT ghl_contact_id FROM onboarding_submissions WHERE player_account_id = ?1 AND ghl_contact_id IS NOT NULL`;
  const [events, decisions, cv, video] = await Promise.all([
    database.prepare(`SELECT e.at, e.kind, ${ACTOR_SQL} AS actor, e.detail_json AS detail FROM plan_events e LEFT JOIN account a ON a.id = e.actor_user_id WHERE e.submission_id = ? AND e.kind NOT IN ${INTERNAL_EVENTS_SQL} AND ${footageEventOpenSql("e")} ORDER BY e.at, e.rowid`).bind(id).all<{ at: string; kind: string; actor: string; detail: string }>(),
    database.prepare("SELECT d.decided_at AS at, d.decision AS kind, COALESCE(a.name, '') AS actor, COALESCE(d.reason, '') AS detail FROM onboarding_decisions d LEFT JOIN account a ON a.id = d.actor_user_id WHERE d.submission_id = ?").bind(id).all<{ at: string; kind: string; actor: string; detail: string }>(),
    // Review round 2, item 6: besides the approvals, the player-visible portal messages with their text, actor and time: a CV rejection note (own_failed), changes or a revision
    // requested on a CV, the video's missing-files message and the player's video revision request.
    database.prepare(`SELECT e.created_at AS at, 'cv_' || e.to_status AS kind, ${ACTOR_SQL} AS actor, COALESCE(e.note, '') AS detail FROM player_cv_events e LEFT JOIN account a ON a.id = e.actor_account_id
      WHERE e.to_status IN ('approved', 'own_failed', 'revision_requested') AND e.from_status != e.to_status AND e.contact_id IN (${contacts})`).bind(account).all<{ at: string; kind: string; actor: string; detail: string }>(),
    database.prepare(`SELECT e.created_at AS at, 'video_' || e.to_status AS kind, ${ACTOR_SQL} AS actor, COALESCE(e.note, '') AS detail FROM player_video_events e JOIN player_videos v ON v.id = e.video_id LEFT JOIN account a ON a.id = e.actor_id
      WHERE e.to_status IN ('done', 'files_missing', 'revision') AND (e.from_status IS NULL OR e.from_status != e.to_status) AND v.ghl_contact_id IN (${contacts}) AND ${videoOpenSql("v")}`).bind(account).all<{ at: string; kind: string; actor: string; detail: string }>(),
  ]);
  return [
    ...events.results.map(row => ({ ...row, source: "payment" })), ...decisions.results.map(row => ({ ...row, source: "approval" })),
    ...cv.results.map(row => ({ ...row, source: "cv" })), ...video.results.map(row => ({ ...row, source: "video" })),
  ].sort((a, b) => a.at.localeCompare(b.at));
}
const csvCell = (value: string) => /[",\n\r]/.test(value) || /^[=+\-@]/.test(value) ? `"${(/^[=+\-@]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"` : value;
export const evidenceCsv = (rows: readonly EvidenceRow[]) => ["at,source,kind,actor,detail", ...rows.map(row => [row.at, row.source, row.kind, row.actor, row.detail].map(csvCell).join(","))].join("\r\n") + "\r\n";

/** GET /api/approvals/[id]/evidence?format=csv|json: a download for a funds reviewer (item 23). */
export async function evidenceExport(request: Request, deps: FlowDeps, user: Parameters<typeof reviewerGate>[2], id: string): Promise<Response> {
  try {
    const denial = await reviewerGate(request, deps, user);
    if (denial) return denial;
    if (!ID.test(id)) return json({ error: "Registration not found." }, 404);
    const rows = await evidenceRows(deps.database, id);
    if (!rows) return json({ error: "Registration not found." }, 404);
    const format = new URL(request.url).searchParams.get("format") === "json" ? "json" : "csv";
    await record(deps, id, "evidence_exported", { format }, user!.id);
    const name = `evidence-${id.slice(0, 8)}.${format}`;
    return new Response(format === "json" ? JSON.stringify({ submission: id, exportedAt: iso((deps.now ?? Date.now)()), events: rows }, null, 2) : evidenceCsv(rows), {
      headers: { "content-type": format === "json" ? "application/json" : "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
    });
  } catch { log("payment_evidence_failed"); return json({ error: "The export could not be made. Try again." }, 500); }
}

/* ---------- Settings route (item 12) ---------- */

/**
 * GET|PUT /api/settings/payment for a funds reviewer: the switch, the bank details per currency and the FX rates. A PUT body:
 * `{ flow?, banks?: { EUR: {...} | null, "EUR:swift": {...} | null }, rates?: { USD: "1.08" | null } }`. New offers lock the rates set here when they are made.
 * Issue #428: `EUR:swift` is the optional EUR SWIFT account (`bank:EUR:swift`, with the intermediary bank fields); it is refused without a EUR (SEPA) account. A `revolutTag`
 * from an older page is ignored (the Revolut card is gone).
 */
/** Issue #428: the settings' name of a bank key ("EUR (SWIFT)" for the second EUR account). */
const bankKeyLabel = (key: BankKey) => key === EUR_SWIFT ? "EUR (SWIFT)" : key;
export const SWIFT_NEEDS_SEPA = "Enter the EUR (SEPA) account too: the SWIFT account is the second EUR account.";
export async function paymentSettingsRoute(request: Request, deps: FlowDeps, user: Parameters<typeof reviewerGate>[2]): Promise<Response> {
  try {
    const denial = await reviewerGate(request, deps, user);
    if (denial) return denial;
    if (request.method === "GET") return json({ settings: await readPaymentSettings(deps.database) });
    const body = await request.json().catch(() => null) as { flow?: unknown; banks?: Record<string, unknown>; rates?: Record<string, unknown>; welcomeVideoUrl?: unknown; firstWeekVideoUrl?: unknown; filmingGuideVideoUrl?: unknown;
      tolerance?: unknown; autoConvert?: unknown } | null;
    if (!body || typeof body !== "object") return json({ error: "Invalid request." }, 400);
    const at = iso((deps.now ?? Date.now)()), statements: D1PreparedStatement[] = [];
    // Issue #344: the tolerance (EUR, "15.00") and auto convert ("Auto convert foreign payments") are the funds approver's only; a funds reviewer who is not one gets 403.
    if (body.tolerance !== undefined || body.autoConvert !== undefined) {
      if (!(await canWithSettings(deps.database, user!, "funds.approve"))) return json({ error: APPROVER_ONLY }, 403);
      if (body.tolerance !== undefined) {
        const minor = typeof body.tolerance === "string" && /^\d{1,3}(\.\d{1,2})?$/.test(body.tolerance.trim()) ? Math.round(Number(body.tolerance.trim()) * 100) : NaN;
        if (!Number.isInteger(minor) || minor < 0 || minor > MAX_TOLERANCE_MINOR) return json({ error: `Enter the tolerance in euros, from 0 to ${euro(MAX_TOLERANCE_MINOR)}.`, fields: { tolerance: "Enter an amount from 0 to 100." } }, 400);
        // Issue #592: the flat tolerance is also the R3 tolerance cap (`short_payment_tolerance_cap_minor`); both keys move together.
        statements.push(settingStatement(deps.database, TOLERANCE_SETTING, String(minor), at, user!.id), settingStatement(deps.database, TOLERANCE_CAP_SETTING, String(minor), at, user!.id));
      }
      if (body.autoConvert !== undefined) {
        if (typeof body.autoConvert !== "boolean") return json({ error: "Invalid request." }, 400);
        statements.push(settingStatement(deps.database, AUTO_CONVERT_SETTING, body.autoConvert ? "on" : "off", at, user!.id));
      }
    }
    if (body.flow !== undefined) { if (typeof body.flow !== "boolean") return json({ error: "Invalid request." }, 400); statements.push(settingStatement(deps.database, FLOW_SETTING, body.flow ? "on" : "off", at, user!.id)); }
    const banks = body.banks ?? {};
    for (const [currency, value] of Object.entries(banks)) {
      if (!isBankKey(currency)) return json({ error: "Unknown currency." }, 400);
      if (value === null) { statements.push(settingStatement(deps.database, `bank:${currency}`, null, at, user!.id)); continue; }
      const parsed = bankDetailsSchema.safeParse(value);
      if (!parsed.success) return json({ error: `Check the ${bankKeyLabel(currency)} bank details: account name, bank and account number are required.` }, 400);
      statements.push(settingStatement(deps.database, `bank:${currency}`, JSON.stringify(parsed.data), at, user!.id));
    }
    // Issue #428: a SWIFT account needs the SEPA one next to it (`bank:EUR` stays the EUR account players see first).
    if (EUR_SWIFT in banks || "EUR" in banks) {
      const current = (EUR_SWIFT in banks && "EUR" in banks) ? null : (await readPaymentSettings(deps.database)).banks;
      const sepa = "EUR" in banks ? banks.EUR !== null : !!current?.EUR, swift = EUR_SWIFT in banks ? banks[EUR_SWIFT] !== null : !!current?.[EUR_SWIFT];
      if (swift && !sepa) return json({ error: SWIFT_NEEDS_SEPA }, 400);
    }
    for (const [currency, value] of Object.entries(body.rates ?? {})) {
      if (!BANK_CURRENCIES.includes(currency as BankCurrency) || currency === "EUR") return json({ error: "Unknown currency." }, 400);
      if (value === null) { statements.push(settingStatement(deps.database, `fx:${currency}`, null, at, user!.id)); continue; }
      if (typeof value !== "string" || !rateOk(value.trim())) return json({ error: `Enter the ${currency} rate as units per 1 EUR, for example 1.08.` }, 400);
      statements.push(settingStatement(deps.database, `fx:${currency}`, value.trim(), at, user!.id));
    }
    // Issue #761: the welcome video's YouTube or Vimeo link, stored as typed (players get its embed address); empty or null clears it, which hides the video. The form sends the link with every save, so the one already saved passes.
    if (body.welcomeVideoUrl !== undefined) {
      const text = typeof body.welcomeVideoUrl === "string" ? body.welcomeVideoUrl.trim() : body.welcomeVideoUrl === null ? "" : undefined;
      if (text === undefined || text.length > 500 || (text && !welcomeLinkUrl(text, (await readPaymentSettings(deps.database)).welcomeVideoUrl))) return json({ error: `${WELCOME_VIDEO_LINK_ERROR} The saved link is unchanged.` }, 400);
      statements.push(settingStatement(deps.database, WELCOME_VIDEO_SETTING, text || null, at, user!.id));
    }
    // Issue #227: the "Your first week, from Jay" video, the same rules.
    if (body.firstWeekVideoUrl !== undefined) {
      const text = typeof body.firstWeekVideoUrl === "string" ? body.firstWeekVideoUrl.trim() : body.firstWeekVideoUrl === null ? "" : undefined;
      if (text === undefined || text.length > 500 || (text && !httpsVideoUrl(text))) return json({ error: "Enter the first week video's embed link, starting with https://." }, 400);
      statements.push(settingStatement(deps.database, FIRST_WEEK_VIDEO_SETTING, text || null, at, user!.id));
    }
    // Issue #228: the filming guide video file; empty or null clears it, which turns the footage gate off.
    if (body.filmingGuideVideoUrl !== undefined) {
      const text = typeof body.filmingGuideVideoUrl === "string" ? body.filmingGuideVideoUrl.trim() : body.filmingGuideVideoUrl === null ? "" : undefined;
      if (text === undefined || text.length > FILMING_GUIDE_URL_MAX || (text && !filmingGuideUrl(text))) return json({ error: FILMING_GUIDE_URL_ERROR }, 400);
      statements.push(settingStatement(deps.database, FILMING_GUIDE_SETTING, text || null, at, user!.id));
    }
    if (statements.length) await deps.database.batch(statements);
    // The values are not logged: only that settings changed. Issue #344: a tolerance or auto convert change goes to the audit log with its new value (not a secret).
    console.log(JSON.stringify({ event: "payment_settings_changed" }));
    if (body.tolerance !== undefined || body.autoConvert !== undefined)
      await audit(user!.id, "settings.payment_tolerance_changed", user!.id, { ...(body.tolerance !== undefined ? { tolerance: String(body.tolerance) } : {}), ...(body.autoConvert !== undefined ? { autoConvert: String(body.autoConvert) } : {}) }, deps.database).catch(() => log("audit_failed"));
    return json({ ok: true, settings: await readPaymentSettings(deps.database) });
  } catch { log("payment_settings_failed"); return json({ error: "The settings could not be saved. Try again." }, 500); }
}

/**
 * PUT /api/users/[id]/funds-reviewer `{ enabled }` (review item 1). Only an active funds reviewer grants or removes the flag, only for another account (nobody changes their own),
 * and only an active admin can hold it. The first funds reviewers do not come from this route: locally `payments:seed --reviewer`, on staging and production
 * `funds-reviewer:bootstrap` (scripts/funds-reviewer-bootstrap.ts), which works only while no active funds reviewer exists.
 */
export const FUNDS_REVIEWER_ONLY = "Only a funds reviewer can grant or remove this permission.";
/** Issue #344: the refusal of an approver-only action (403). */
export const APPROVER_ONLY = "Only the funds approver can do this.";
/** Whether `viewer` may change the funds reviewer flag of account `id` (the user page shows the switch only then). */
export const canSetFundsReviewer = async (database: D1Database, viewerId: string, id: string) => viewerId !== id && await isFundsReviewer(database, viewerId)
  // QA F2: on a funds approver, only another funds approver sees the switch (the server refuses anyone else).
  && (!(await isFundsApprover(database, id)) || await isFundsApprover(database, viewerId));
export async function setFundsReviewer(request: Request, database: D1Database, actor: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null, id: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!actor || actor.status !== "active") return json({ error: "Sign in required." }, 401);
    if (actor.mustChangePassword || !(await canWithSettings(database, actor, "funds.review"))) return json({ error: FUNDS_REVIEWER_ONLY }, 403);
    const body = await request.json().catch(() => null) as { enabled?: unknown } | null;
    if (!body || typeof body.enabled !== "boolean" || !ID.test(id)) return json({ error: "Invalid request." }, 400);
    // Issue #344, QA F2: the funds approver needs the funds reviewer flag, so removing it from an approver is an approver's decision, and never removes the last approver.
    const removesApprover = !body.enabled && await isFundsApprover(database, id);
    if (removesApprover && !(await canWithSettings(database, actor, "funds.approve"))) return json({ error: APPROVER_FLAG_ONLY }, 403);
    if (removesApprover && !(await otherApproverExists(database, id))) return json({ error: LAST_APPROVER }, 409);
    if (actor.id === id) return json({ error: "You cannot change your own funds reviewer permission. Ask another funds reviewer." }, 403);
    const done = await database.prepare(`UPDATE account SET is_funds_reviewer = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ? ${body.enabled ? "AND role = 'admin' AND status = 'active'" : `AND (${keepsAnApprover})`}`)
      .bind(body.enabled ? 1 : 0, id, ...(body.enabled ? [] : [id])).run();
    if (done.meta.changes !== 1) return body.enabled ? json({ error: "Only an active admin can be a funds reviewer." }, 409) : json({ error: LAST_APPROVER }, 409);
    await audit(actor.id, "user.funds_reviewer_changed", id, { after: String(body.enabled) }, database).catch(() => log("audit_failed"));
    return json({ ok: true, enabled: body.enabled });
  } catch { log("funds_reviewer_failed"); return json({ error: "The setting could not be saved." }, 500); }
}

/**
 * Issue #344: PUT /api/users/[id]/funds-approver `{ enabled }`. Only the funds approver grants or removes the flag, only for another account (nobody changes their own), and only a
 * funds reviewer (an active admin) can hold it. The first approver comes from `funds-reviewer:bootstrap --approver` (staging: the seeded admin), which works only while there is none.
 */
/** QA F2: the refusals that keep at least one funds approver. */
export const APPROVER_FLAG_ONLY = "Only the funds approver can remove the funds reviewer permission of a funds approver.";
export const LAST_APPROVER = "This is the last funds approver. Make another funds reviewer the funds approver first, so the portal always has one.";
/** SQL (binds the account id): the account is not an approver now, or another active approver stays. In the UPDATE itself, so two removals at once cannot leave none. */
const keepsAnApprover = `NOT (role = 'admin' AND status = 'active' AND is_funds_reviewer = 1 AND is_funds_approver = 1)
  OR EXISTS (SELECT 1 FROM account o WHERE o.id != ? AND o.role = 'admin' AND o.status = 'active' AND o.is_funds_reviewer = 1 AND o.is_funds_approver = 1)`;
const otherApproverExists = async (database: D1Database, id: string) =>
  (await database.prepare("SELECT 1 AS ok FROM account WHERE id != ? AND role = 'admin' AND status = 'active' AND is_funds_reviewer = 1 AND is_funds_approver = 1").bind(id).first()) !== null;
export const canSetFundsApprover = async (database: D1Database, viewerId: string, id: string) => viewerId !== id && await isFundsApprover(database, viewerId);
export async function setFundsApprover(request: Request, database: D1Database, actor: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null, id: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!actor || actor.status !== "active") return json({ error: "Sign in required." }, 401);
    if (actor.mustChangePassword || !(await canWithSettings(database, actor, "funds.approve"))) return json({ error: "Only the funds approver can grant or remove this permission." }, 403);
    const body = await request.json().catch(() => null) as { enabled?: unknown } | null;
    if (!body || typeof body.enabled !== "boolean" || !ID.test(id)) return json({ error: "Invalid request." }, 400);
    // QA F2: never remove the last funds approver (checked again in the UPDATE).
    if (!body.enabled && await isFundsApprover(database, id) && !(await otherApproverExists(database, id))) return json({ error: LAST_APPROVER }, 409);
    if (actor.id === id) return json({ error: "You cannot change your own funds approver permission." }, 403);
    const done = await database.prepare(`UPDATE account SET is_funds_approver = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ? ${body.enabled ? "AND role = 'admin' AND status = 'active' AND is_funds_reviewer = 1" : `AND (${keepsAnApprover})`}`)
      .bind(body.enabled ? 1 : 0, id, ...(body.enabled ? [] : [id])).run();
    if (done.meta.changes !== 1) return body.enabled ? json({ error: "Only an active admin who is a funds reviewer can be the funds approver." }, 409) : json({ error: LAST_APPROVER }, 409);
    await audit(actor.id, "user.funds_approver_changed", id, { after: String(body.enabled) }, database).catch(() => log("audit_failed"));
    return json({ ok: true, enabled: body.enabled });
  } catch { log("funds_approver_failed"); return json({ error: "The setting could not be saved." }, 500); }
}
