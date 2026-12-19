import { z } from "zod";
import type { ApprovalNotice } from "@/lib/approval-notice";
import { withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { PAYMENT_LINK_INVALID, PAYMENT_LINK_TOO_MANY, PAYMENT_TOKEN, PAYMENT_URL_MAX, NOTHING_LEFT_TO_PAY, PAYMENT_LINK_BALANCE_STATUSES, PAYMENT_LINK_STATUSES, canManagePaymentLink, canSendPaymentLink, linkBalanceMinor, paymentLinkBlock, paymentLinkMail, paymentLinkUsable, payProfile, payReceipt, validatePaymentUrl } from "@/lib/payment-link";
import type { PaymentLinkRow } from "@/lib/payment-link";
import { mailAllowed, mailRefusalMessage } from "@/lib/mail-guard";
import { approvalStatusLabel } from "@/lib/player-approvals";
import type { PayProfile, PayReceipt } from "@/lib/payment-link";
import { MAX_UPLOAD_BYTES, checkReceiptFile, cleanFileName, receiptType } from "@/lib/receipt";
import type { StoredReceipt } from "@/lib/receipt";
import type { AppEnvironment } from "@/lib/version";
import { businessToday, formatMinor, payFigures, summarize } from "@/lib/payments";
import type { LedgerLine } from "@/lib/payments";
import type { Mailer } from "./approval-notice";
import { ID, denied, gate, log } from "./closers";
import type { CloserDeps } from "./closers";
import { RATE_WINDOW_SECONDS, readCapped, withinRateLimit } from "./onboarding";
import { entryStatements, ledgerLines, ledgerStatement, linkPaymentEntry, loadLedger } from "./payments-ledger";
import { randomToken, tokenHash } from "./password";
import { requireSameOrigin } from "./security";
import { consentStatement } from "./privacy-consent";
import { DEFAULT_BUSINESS_ZONE, linkExpiryMs, liveHeldDate } from "@/lib/link-expiry";
import type { LinkPlan } from "@/lib/link-expiry";
import { zoneCity } from "@/lib/letter-fields";
import { playerDate } from "@/lib/dates";
import { readR3Settings } from "@/lib/r3-settings";

/** Who the receipt form's tick speaks for (issue #279): the guardian when a guardian filled the registration, else the player. */
const payerRespondent = (answersJson: string): "player" | "guardian" => { try { return (JSON.parse(answersJson) as { respondentRole?: unknown }).respondentRole === "guardian" ? "guardian" : "player"; } catch { return "player"; } };

/**
 * The one-time payment link (plan 0067, rebuilt from the design of plan 0063). Two halves.
 *
 * Sending (`sendLink`, signed in): an admin (from Approvals or the player page), or the closer who submitted the player (from their own player page), makes a link for a submission that is
 * awaiting payment, pending review or sent back for changes. The token is 32 random bytes and only its SHA-256 is stored. One link per submission is open at a time: the new row
 * revokes the old one in the same batch (and a partial unique index makes a race lose cleanly). The email goes out through the one mailer (`approvalMailer`), which outside production
 * only emails delivered@resend.dev only (TEST_MAIL_RECIPIENTS): a refused or unconfigured send creates no link at all, and a send that fails after the link was made revokes it again, so a link
 * that was not delivered is never left open. Nothing here throws into the caller's save. The link and the token are never logged. One exception to "nothing leaves the response":
 * a LOCAL run returns the link in the response of the sender (never in a log), so the flow can be tried without mail.
 *
 * The player's page (`readPayLink`, `uploadReceipt`, no sign-in): the token is the only credential. A used, revoked, expired or unknown token (or one that is not even a token) all
 * answer with the same words and the same status, so nothing says whether a token ever existed. Both calls are rate limited per address. An upload checks the file with the shared receipt rules
 * (lib/receipt.ts), stores it in the private bucket, and in ONE batch marks the link used, moves the submission to pending_review (the new file is listed first, earlier ones stay listed) and posts the unpaid balance as a Provisional
 * payment (plan 0079, `linkPaymentEntry`). The first two statements carry the status and version condition, so a link cannot be used twice and a submission that was decided in the meantime is left alone; the entry goes in only after both.
 * The page's money comes from the ledger (`payFigures`), and it is never logged.
 */

/** The address a request comes from, for the rate limit. */
export const clientAddress = (headers: Headers) => headers.get("cf-connecting-ip") || "local";
const PAY_RATE_LIMIT = 40;

const json = (body: Record<string, unknown>, status: number, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const iso = (ms: number) => new Date(ms).toISOString();
const sqlList = (values: readonly string[]) => values.map(value => `'${value}'`).join(", ");
/** Statuses an upload moves to pending_review (the no-price fallback set); approved stays approved (plan 0095). */
const STATUS_LIST = sqlList(PAYMENT_LINK_STATUSES);
const ANY_STATUS_LIST = sqlList(PAYMENT_LINK_BALANCE_STATUSES);
/** A submission that a correction has not replaced. */
const NOT_REPLACED = "NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)";

/* ---------- Sending ---------- */

export type IssueDeps = {
  database: D1Database;
  /** Undefined when the mail settings (RESEND_API_KEY, RESEND_MAIL_FROM) are missing. */
  mailer: Mailer | undefined;
  environment: AppEnvironment;
  /** The guard list (TEST_MAIL_RECIPIENTS): outside production only these addresses are emailed. */
  testRecipients: readonly string[];
  /** The portal's own address (APP_URL), never taken from a request body. */
  baseUrl: string;
  now?: () => number;
  newId?: () => string;
};
/** `refused`: the guard would not email this address (nothing was created). `not_configured`: no mail settings (nothing was created). `failed`: the email did not go and the new link was revoked. */
export type IssueResult = { status: "sent" | "not_sent" | "failed" | "refused" | "not_configured"; /** Local runs only: the link, because nothing may be emailed there. */ link?: string };

/**
 * Makes a fresh link for the submission (any open one revoked) and emails it. Throws only when the database fails; the other outcomes are returned.
 * A link is created only when the email can be attempted (production, or staging with the address on the list), except in a local run, which always makes the link and returns it.
 */
export async function issuePaymentLink(deps: IssueDeps, input: { submissionId: string; createdBy: string; to: string; firstName: string; paymentUrl: string | null; /** The email's detail rows: the player's full name and the balance as text. */ playerName?: string; amount?: string }): Promise<IssueResult> {
  const { database, environment } = deps, local = environment === "local", allowed = mailAllowed(environment, deps.testRecipients, input.to);
  if (!local) {
    if (!deps.mailer) { log("payment_link_mail_unconfigured"); return { status: "not_configured" }; }
    if (!allowed) { log("payment_link_refused"); return { status: "refused" }; }
  }
  const nowMs = (deps.now ?? Date.now)(), at = iso(nowMs);
  // Issue #595 (R3 4.4, 5.3): the link works to the place held date at 23:59 in the player's zone (never under 72 hours), or 30 days with no held date; the email says the same.
  const [settings, plan] = await Promise.all([readR3Settings(database), database.prepare("SELECT p.reference, p.offer_expires_on, p.offer_deadline_at, p.offer_zone, s.status FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE p.submission_id = ?").bind(input.submissionId)
    .first<LinkPlan & { reference: string }>().catch(() => null)]);
  const held = plan ? liveHeldDate(plan, nowMs, DEFAULT_BUSINESS_ZONE) : null, expires = iso(linkExpiryMs({ sentAtMs: nowMs, held, settings }));
  const token = randomToken(), hash = await tokenHash(token), id = (deps.newId ?? crypto.randomUUID.bind(crypto))();
  await database.batch([
    database.prepare("UPDATE payment_links SET revoked_at = ? WHERE submission_id = ? AND used_at IS NULL AND revoked_at IS NULL").bind(at, input.submissionId),
    database.prepare("INSERT INTO payment_links(id,submission_id,token_hash,payment_url,created_by_user_id,created_at,expires_at) VALUES (?,?,?,?,?,?,?)").bind(id, input.submissionId, hash, input.paymentUrl, input.createdBy, at, expires),
  ]);
  const link = new URL(`/pay/${token}`, deps.baseUrl).href;
  const note = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values, id).run();
  if (!deps.mailer || !allowed) {
    // Only a local run gets here. It prints nothing; the sender gets the link in the response.
    log("payment_link_not_sent_local");
    await note("UPDATE payment_links SET send_error = 'not_sent_environment' WHERE id = ?").catch(() => undefined);
    return { status: "not_sent", link };
  }
  try {
    await deps.mailer(paymentLinkMail({ to: input.to, firstName: input.firstName, link, playerName: input.playerName, amount: input.amount, reference: plan?.reference,
      life: held ? { heldUntil: playerDate(held.date), city: zoneCity(held.zone) } : { days: settings.link_no_held_date_days } }));
    await note("UPDATE payment_links SET sent_at = ?, send_error = NULL WHERE id = ?", iso((deps.now ?? Date.now)()));
    return { status: "sent", ...(local ? { link } : {}) };
  } catch {
    log("payment_link_send_failed");
    if (local) { await note("UPDATE payment_links SET send_error = 'send_failed' WHERE id = ?").catch(() => undefined); return { status: "not_sent", link }; }
    // The email did not go, so nobody has this link: revoke it rather than leave an open link nobody can use. The sender can send again.
    await note("UPDATE payment_links SET send_error = 'send_failed', revoked_at = ? WHERE id = ?", iso((deps.now ?? Date.now)())).catch(() => undefined);
    return { status: "failed" };
  }
}

export type SendDeps = CloserDeps & { issue: () => Promise<IssueDeps> };
const sendBody = z.strictObject({ paymentUrl: z.string().max(PAYMENT_URL_MAX).optional() });

/** The submission as the senders read it. */
export type LinkTarget = { id: string; status: string; player_email: string; answers_json: string; submitted_by_user_id: string | null; replaced: number; /** Plan 0108: 2 is the new flow, which has no payment link. */ flow_version?: number; /** `linkBalanceMinor` of the ledger (plan 0095). */ balance: number | null; /** The ledger's currency, for the email's amount. */ currency?: string };
/** Reads the submission a link is for, whether a correction has replaced it, and the balance a link would ask for. */
export async function loadLinkTarget(database: D1Database, id: string): Promise<LinkTarget | null> {
  const row = await database.prepare(`SELECT s.id, s.status, s.player_email, s.answers_json, s.submitted_by_user_id, s.flow_version,
    EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id) AS replaced FROM onboarding_submissions s WHERE s.id = ?`).bind(id).first<Omit<LinkTarget, "balance">>();
  if (!row) return null;
  const summary = summarize(await loadLedger(database, id));
  return { ...row, balance: linkBalanceMinor(summary), currency: summary.currency };
}

/**
 * The one send function behind both routes (POST /api/approvals/<id>/payment-link for admins, POST /api/closers/players/<id>/payment-link for admins and the submitting closer): the
 * status rule, the link, the email, and the words for each outcome. The caller has already decided who may send; this decides whether the registration can be sent a link.
 * Answers: 409 when the status or a correction rules it out, 503 without mail settings, 422 when the staging guard refuses the address, 502 when the email failed (no link left open), else 200.
 */
export async function sendLink(issue: () => Promise<IssueDeps>, input: { userId: string; target: LinkTarget; paymentUrl: string | null }): Promise<Response> {
  const { target } = input;
  if (target.flow_version === 2) return denied(409, "This registration uses the new payment flow: the player pays from their payment screen, not a payment link.");
  const block = paymentLinkBlock({ status: target.status, remainingMinor: target.balance, replaced: target.replaced !== 0 });
  if (block === "replaced") return denied(409, "A corrected registration replaced this one. Send the payment link from the new one.");
  if (block === "status") return denied(409, `A payment link cannot be sent while the registration is ${approvalStatusLabel(target.status)}.`);
  if (block === "paid") return denied(409, NOTHING_LEFT_TO_PAY);
  const answers = withDefaults(JSON.parse(target.answers_json) as Partial<OnboardingAnswers>);
  let deps: IssueDeps, result: IssueResult;
  try {
    deps = await issue();
    result = await issuePaymentLink(deps, { submissionId: target.id, createdBy: input.userId, to: target.player_email, firstName: answers.firstName, paymentUrl: input.paymentUrl,
      playerName: `${answers.firstName} ${answers.lastName}`.trim(), ...(target.balance !== null ? { amount: formatMinor(target.balance, target.currency ?? "") } : {}) });
  } catch { log("payment_link_create_failed"); return denied(500, "The payment link could not be created. Try again."); }
  if (result.status === "not_configured") return denied(503, "Email is not set up, so the payment link cannot be sent. Ask the owner to set the sender address (RESEND_MAIL_FROM).");
  if (result.status === "refused") return denied(422, mailRefusalMessage(deps.environment));
  if (result.status === "failed") return denied(502, "The email could not be sent, so no link was made. Send it again in a moment.");
  return json({ ok: true, result: result.status, ...(result.link ? { link: result.link } : {}) }, 200);
}

/**
 * POST /api/closers/players/<id>/payment-link: send (or send again) the payment link from the player page. Same gate as the other Closer Dashboard handlers (not cross-site, a session, an admin or a closer past the first password change,
 * rate limited). Only an admin or the closer who submitted the player may send: anyone else is answered 404, like the player page itself. Body: `{ paymentUrl? }`, https only.
 */
export async function sendPaymentLink(request: Request, deps: SendDeps, id: string): Promise<Response> {
  try {
    const denial = await gate(request, deps);
    if (denial instanceof Response) return denial;
    const { user } = denial;
    if (!ID.test(id)) return denied(404, "Player not found.");
    const parsed = sendBody.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return denied(400, "Invalid request.");
    const url = validatePaymentUrl(parsed.data.paymentUrl);
    if (!url.ok) return json({ error: url.message, fields: { paymentUrl: url.message } }, 400);
    const target = await loadLinkTarget(deps.database, id);
    if (!target || !canManagePaymentLink(user, target.submitted_by_user_id)) return denied(404, "Player not found.");
    return await sendLink(deps.issue, { userId: user.id, target, paymentUrl: url.url });
  } catch {
    log("payment_link_send_handler_failed");
    return denied(500, "The payment link could not be sent. Try again.");
  }
}

/** The request body of the Approvals route, checked the same way. */
export function parseSendBody(value: unknown): { ok: true; url: string | null } | { ok: false; response: Response } {
  const parsed = sendBody.safeParse(value ?? {});
  if (!parsed.success) return { ok: false, response: denied(400, "Invalid request.") };
  const url = validatePaymentUrl(parsed.data.paymentUrl);
  return url.ok ? { ok: true, url: url.url } : { ok: false, response: json({ error: url.message, fields: { paymentUrl: url.message } }, 400) };
}

/* ---------- The player's page ---------- */

export type PayDeps = {
  database: D1Database;
  /** Private R2 bucket (PORTAL_FILES). Without it an upload is refused (503) rather than accepted without its file. */
  files: R2Bucket | undefined;
  now?: () => number;
  /** The business time zone for the date paid of a link entry (default Asia/Manila). */
  zone?: string;
  /** Emails the Player Approvers that a receipt is waiting (plan 0039). It must not throw (`notifyApprovers` never does). */
  notifier?: (notice: Omit<ApprovalNotice, "baseUrl">) => Promise<void>;
  /** Hands the notification to the runtime to finish after the response (`ctx.waitUntil`). Without it the handler waits for the notifier. */
  defer?: (work: Promise<unknown>) => void;
};

type LinkRow = PaymentLinkRow & {
  id: string; submission_id: string; payment_url: string | null; status: string; version: number; answers_json: string; files_json: string; submitted_by_email: string | null; closer_name: string | null; resubmitted_from: string | null; ghl_contact_id: string | null;
};
/**
 * The link with its submission and the submission's ledger, only when it can still be used: not used, not revoked, not expired, the submission still waiting for or open
 * to a receipt, and not replaced by a correction. One D1 call (issue #660): the link and the ledger come in one batch keyed by the token's hash, so they are also read together.
 */
async function usableLink(database: D1Database, token: string, now: number): Promise<{ link: LinkRow; ledger: LedgerLine[] } | null> {
  if (!PAYMENT_TOKEN.test(token)) return null;
  const hash = await tokenHash(token);
  const [found, lines] = await database.batch([
    database.prepare(`SELECT l.id, l.submission_id, l.payment_url, l.sent_at, l.send_error, l.used_at, l.revoked_at, l.expires_at, s.status, s.version, s.answers_json, s.files_json, s.submitted_by_email,
        s.resubmitted_from, s.ghl_contact_id, c.name AS closer_name FROM payment_links l JOIN onboarding_submissions s ON s.id = l.submission_id LEFT JOIN account c ON c.id = s.submitted_by_user_id
      WHERE l.token_hash = ? AND ${NOT_REPLACED}`).bind(hash),
    ledgerStatement(database, "(SELECT submission_id FROM payment_links WHERE token_hash = ?)", hash),
  ]);
  const link = found.results[0] as LinkRow | undefined;
  if (!link || !paymentLinkUsable(link, now)) return null;
  const ledger = ledgerLines(lines.results);
  // The same rule as sending (plan 0095): a link sent before the balance reached zero is dead afterwards.
  return canSendPaymentLink({ status: link.status, remainingMinor: linkBalanceMinor(summarize(ledger)), replaced: false }) ? { link, ledger } : null;
}

/** What the player's page shows. No token, no hash, no internal note, no closer name. */
export type PayView = { profile: PayProfile; receipt: PayReceipt; firstName: string; paymentUrl: string | null; expiresAt: string; /** A receipt is already on file: the new one replaces it for the review. */ replacing: boolean };
export type PayRead = { state: "invalid" } | { state: "limited" } | { state: "ready"; view: PayView };

/** Reads the page for a token. Rate limited per address; every kind of unusable token is `invalid`. */
export async function readPayLink(deps: PayDeps, token: string, address: string): Promise<PayRead> {
  try {
    const now = (deps.now ?? Date.now)();
    if (!(await withinRateLimit(deps.database, address, now, "pay-link", PAY_RATE_LIMIT))) return { state: "limited" };
    const usable = await usableLink(deps.database, token, now);
    if (!usable) return { state: "invalid" };
    const { link, ledger } = usable, answers = withDefaults(JSON.parse(link.answers_json) as Partial<OnboardingAnswers>);
    return { state: "ready", view: { profile: payProfile(answers), receipt: payReceipt(answers, payFigures(ledger)), firstName: answers.firstName, paymentUrl: link.payment_url, expiresAt: link.expires_at, replacing: link.files_json !== "[]" } };
  } catch {
    log("pay_page_failed");
    return { state: "invalid" };
  }
}

const invalid = () => json({ error: PAYMENT_LINK_INVALID }, 410);
const PAY_PARTS = new Set(["receipt", "consent"]);

/**
 * POST /api/pay/<token>: the player's receipt (multipart: `receipt`, `consent` = "true"). No session. Order: same origin, rate limit, the token (before the body is read), the size cap on the
 * bytes received, the parts, the consent, the shared file check, then the private bucket and the one batch. A used, revoked, expired or unknown token is a 410 with the one generic message.
 */
export async function uploadReceipt(request: Request, deps: PayDeps, token: string): Promise<Response> {
  const fail = (stage: string) => log(`pay_upload_failed_${stage}`);
  try {
    try { requireSameOrigin(request); } catch { return denied(403, "Forbidden."); }
    const now = (deps.now ?? Date.now)();
    let allowed: boolean;
    try { allowed = await withinRateLimit(deps.database, clientAddress(request.headers), now, "pay-link", PAY_RATE_LIMIT); } catch { fail("rate_limit"); return denied(500, "The receipt could not be sent. Try again."); }
    if (!allowed) return json({ error: PAYMENT_LINK_TOO_MANY }, 429, { "retry-after": String(RATE_WINDOW_SECONDS) });
    let link: LinkRow | undefined;
    try { link = (await usableLink(deps.database, token, now))?.link; } catch { fail("lookup"); return denied(500, "The receipt could not be sent. Try again."); }
    if (!link) return invalid();

    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("multipart/form-data")) return denied(400, "The receipt could not be sent. Check the file and try again.");
    const length = Number(request.headers.get("content-length"));
    if (!request.headers.get("content-length") || !Number.isFinite(length)) return denied(411, "The request needs a length.");
    if (length > MAX_UPLOAD_BYTES) return json({ error: "Choose a file up to 10 MB.", fields: { receipt: "Choose a file up to 10 MB." } }, 413);
    const bytes = await readCapped(request, MAX_UPLOAD_BYTES);
    if (!bytes) return json({ error: "Choose a file up to 10 MB.", fields: { receipt: "Choose a file up to 10 MB." } }, 413);
    let form: FormData;
    try { form = await new Response(bytes, { headers: { "content-type": contentType } }).formData(); } catch { return denied(400, "The receipt could not be sent. Check the file and try again."); }
    const keys = [...form.keys()];
    if (keys.some(key => !PAY_PARTS.has(key)) || new Set(keys).size !== keys.length) return denied(400, "The receipt could not be sent. Check the file and try again.");
    const entry = form.get("receipt"), file = entry !== null && typeof entry !== "string" ? entry : undefined;
    const consent = form.get("consent") === "true";
    const fields: Record<string, string> = {};
    let status: 400 | 413 | 415 = 400, kind;
    if (!file) fields.receipt = "Attach the payment receipt.";
    else {
      const checked = await checkReceiptFile(file);
      if (checked.ok) kind = checked.kind; else { status = checked.status; fields.receipt = checked.message; }
    }
    if (!consent) fields.consent = "Confirm the privacy agreement to send your receipt.";
    if (!file || !kind || !consent) return json({ error: Object.values(fields)[0] ?? "Check the form and try again.", fields }, kind ? 400 : status);
    if (!deps.files) { fail("files_unconfigured"); return denied(503, "Receipts cannot be uploaded right now. Try again later."); }

    // Private object: a random name under the submission's folder. The player's file name is kept in files_json only, never in the key.
    const type = receiptType(kind), key = `submissions/${link.submission_id}/${crypto.randomUUID().replaceAll("-", "")}.${type.ext}`;
    const stored: StoredReceipt = { key, name: cleanFileName(file.name), size: file.size, type: type.mime };
    try { await deps.files.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: type.mime } }); } catch { fail("storage"); return denied(500, "The receipt could not be sent. Try again later."); }

    let done = false;
    try {
      const atMs = (deps.now ?? Date.now)(), at = iso(atMs);
      // An approved player stays approved (plan 0095, Q1): the receipt is added and the version moves, nothing else. Every other status moves to pending_review as before.
      const approved = link.status === "approved", nextStatus = approved ? "approved" : "pending_review";
      const entry = linkPaymentEntry(await loadLedger(deps.database, link.submission_id), { linkId: link.id, submissionId: link.submission_id, version: link.version, nextStatus, at, paidOn: businessToday(deps.zone ?? "Asia/Manila", atMs), ghlContactId: link.ghl_contact_id, newId: () => crypto.randomUUID() });
      // One batch, both statements conditional on the status and the version read above: a link cannot be used twice, and a submission decided in the meantime is left alone.
      const ready = `EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.id = ? AND s.version = ? AND s.status IN (${ANY_STATUS_LIST}) AND ${NOT_REPLACED})`;
      const files = `files_json = '[' || ? || CASE WHEN json_array_length(files_json) > 0 THEN ',' || substr(files_json, 2, length(files_json) - 2) ELSE '' END || ']'`;
      const submission = approved
        ? `UPDATE onboarding_submissions AS s SET version = version + 1, updated_at = ?, ${files} WHERE s.id = ? AND s.version = ? AND s.status = 'approved'`
        : `UPDATE onboarding_submissions AS s SET status = 'pending_review', version = version + 1, updated_at = ?, decided_at = NULL, decision_reason = NULL, reviewed_by_user_id = NULL, ${files}
          WHERE s.id = ? AND s.version = ? AND s.status IN (${STATUS_LIST})`;
      const results = await deps.database.batch([
        deps.database.prepare(`UPDATE payment_links SET used_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ? AND ${ready}`).bind(at, link.id, at, link.submission_id, link.version),
        deps.database.prepare(`${submission} AND ${NOT_REPLACED} AND EXISTS (SELECT 1 FROM payment_links WHERE id = ? AND used_at = ?)`).bind(at, JSON.stringify(stored), link.submission_id, link.version, link.id, at),
        ...(entry ? entryStatements(deps.database, entry) : []),
      ]);
      done = results[0].meta.changes === 1 && results[1].meta.changes === 1;
      // Issue #279: the receipt form's privacy tick, with the policy version and the time, once this upload used the link. Its own statement after the save: a failure to
      // record it is logged and never costs the player their receipt.
      if (done) await deps.database.batch([consentStatement(deps.database, { kind: "pay_form_tick", at, actorId: null, submissionId: link.submission_id, respondent: payerRespondent(link.answers_json),
        onlyIf: { sql: "EXISTS (SELECT 1 FROM payment_links WHERE id = ? AND used_at = ?)", binds: [link.id, at] } })]).catch(() => fail("consent_record"));
      // The receipt is in, and the review page still lists the upload. The balance moved between the read and the batch, so an admin adds the amount by hand.
      if (done && entry && results[2].meta.changes !== 1) fail("entry_skipped");
    } catch { fail("database"); }
    if (!done) {
      // Nothing was saved (or the state is unknown): the file is not kept, and the player is told what a dead link says.
      await deps.files.delete(key).catch(() => fail("storage_cleanup"));
      return invalid();
    }
    // The approvers are told after the save and never block it. A replacement for a receipt that is already waiting for review is not announced again.
    if (deps.notifier && link.status !== "pending_review") {
      const answers = withDefaults(JSON.parse(link.answers_json) as Partial<OnboardingAnswers>);
      const sending = deps.notifier({ submissionId: link.submission_id, answers, closer: link.closer_name?.trim() || link.submitted_by_email || "", resubmitted: link.resubmitted_from !== null }).catch(() => fail("notify"));
      if (deps.defer) deps.defer(sending); else await sending;
    }
    return json({ ok: true }, 200);
  } catch {
    log("pay_upload_unhandled");
    return denied(500, "The receipt could not be sent. Try again later.");
  }
}
