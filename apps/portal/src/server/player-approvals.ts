import { z } from "zod";
import { submissionReference, whatsappNumber, withDefaults } from "@/lib/onboarding";
import { RECEIPT_TYPES } from "@/lib/receipt";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { minorToDecimal, summarize } from "@/lib/payments";
import { APPROVAL_VIEW_VALUES, PAYMENTS_TO_CHECK, DECISION_STATUS, approvalStatusLabel, applicantName, canDecide, canViewApprovals, canViewReceipt, decisionSchema, inlineDisposition, reviewGroups } from "@/lib/player-approvals";
import type { ApprovalFile, ApprovalRow, ApprovalStatus, ApprovalViewer, DecidedStatus, PlayerApprover, RegistrationStatus } from "@/lib/player-approvals";
import { canSendPaymentLink, linkBalanceMinor, paymentLinkState } from "@/lib/payment-link";
import type { PaymentLinkInfo, PaymentLinkSummary } from "@/lib/payment-link";
import { APPROVAL_TAG, buildContact, parentEmailField } from "./onboarding-ghl";
import type { ContactMatch } from "./onboarding-ghl";
import { LEDGER_CURRENCY, LEDGER_PRICE, LEDGER_REPORTED, loadLedger } from "./payments-ledger";
import { addPortalOnlyPlayer } from "./portal-only-players";
import { GhlError, createContact, deleteContact, findContactByEmail, findContactByPhone, getContactFields, updateContact, updateTags } from "./ghl";
import type { GhlConfig } from "./ghl";
import { requireSameOrigin } from "./security";
import { loadLinkTarget, parseSendBody, sendLink } from "./payment-links";
import type { IssueDeps } from "./payment-links";

/**
 * Approvals API: the queue, one submission with its decision history, the receipt, and the decisions. Every handler checks, in order:
 * same origin (POST) or not cross-site (GET), a session (401), an admin or a closer (403, plan 0053), and for decisions and receipts the
 * approver rules (403). A closer is read only and only ever reaches the submissions they onboarded: the owner filter is in every query (the list, the tab counts, the detail, the
 * receipt), another closer's id answers 404, and no approver name or list is sent to them. Decisions are for the Player Approver alone. Bodies are validated with zod. An approval must carry the approver's tick that the actual payment was verified (plan 0039), checked before GHL is touched and stored with the decision. Errors are generic; logs carry an event name and a status, never answers, emails or file names.
 * Plan 0067: a submission starts as Awaiting payment (its own tab, not counted in the sidebar badge; a decision on it is a 409 before GHL is touched). An admin sends or resends its
 * payment link from the review page (`sendApprovalPaymentLink`); a closer never can here. After an approval commits, `afterApproval` creates the player's account and sends the activation email.
 * Approval is the only path that writes to GHL: the contact is looked up by player email, then parent email, and updated (or created when neither
 * matches), tagged, and given the mapped fields (plan 0027), and only then is the decision recorded in D1, in one batch that is conditional on the version
 * the approver saw. A failed D1 write after GHL undoes a contact the approval created.
 */
export type ApprovalDeps = {
  database: D1Database;
  /** Private R2 bucket with the receipts. Without it the receipt route answers 503. */
  files: R2Bucket | undefined;
  /** The signed-in account, or null when there is no active session. */
  session: (request: Request) => Promise<ApprovalViewer | null>;
  /** GHL settings; throws a GhlError (503) when GHL is not configured. */
  ghl: () => Promise<GhlConfig>;
  now?: () => number;
  newId?: () => string;
  /**
   * Runs after an approval is committed (plan 0067: the player's account, the activation link and the Welcome PDF email). It must not throw; whatever it does, the approval stays
   * recorded, so a throw or a rejection here is swallowed and logged.
   */
  afterApproval?: (approval: { submissionId: string; email: string; answers: OnboardingAnswers }) => Promise<void> | void;
};

/** The database row of one submission, as the decision and receipt handlers read it. */
type SubmissionRow = { id: string; status: ApprovalStatus; version: number; answers_json: string; files_json: string };
/** The stored receipt. `key` stays on the server: it is never sent to the client. */
type StoredFile = ApprovalFile & { key: string };

const json = (body: Record<string, unknown>, status: number, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const denied = (status: number, error: string) => json({ error }, status);
const generic = () => denied(500, "Applications could not be loaded. Try again.");
const ID = /^[A-Za-z0-9-]{1,64}$/;
/** The answer of the old decision and payment-link routes for a new-flow registration (plan 0108). */
export const NEW_FLOW_REFUSED = "This registration uses the new payment flow. Review it on its page: proof, payment and Funds received.";

/** Logs an event name and a status. Never answers, emails, file names or storage keys. */
const log = (event: string, extra: Record<string, string | number> = {}) => console.error(JSON.stringify({ event, ...extra }));

/**
 * Checks that run before any handler logic. Returns the viewer and the approver list, or the response to send.
 * POST must come from this origin. GET may not come from another site, so a page on another site cannot load a receipt with the staff cookie.
 */
async function gate(request: Request, deps: ApprovalDeps, need: "view" | "decide" | "receipt" | "send") {
  try {
    if (request.method === "POST") requireSameOrigin(request);
    else if (["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) throw new Response("Forbidden", { status: 403 });
  } catch { return denied(403, "Forbidden."); }
  const user = await deps.session(request);
  if (!user || user.status !== "active") return denied(401, "Sign in required.");
  if (!canViewApprovals(user)) return denied(403, "Not allowed.");
  if (need === "decide" && !canDecide(user)) return denied(403, "Only the Player Approver can record a decision.");
  if (need === "send" && user.role !== "admin") return denied(403, "Only an admin can send a payment link from Approvals.");
  if (need === "receipt" && !canViewReceipt(user)) return denied(403, "Receipts are open to admins and to the closer who onboarded the player.");
  return { user, owner: ownerOf(user) };
}

/** The account a query is limited to: undefined for an admin (everything), the account itself for anyone else (a closer), so a new role would start out scoped. */
const ownerOf = (user: ApprovalViewer) => user.role === "admin" ? undefined : user.id;

/** Current assigned admins, without exposing email addresses or credential values. */
async function currentApprovers(database: D1Database): Promise<PlayerApprover[]> {
  const { results } = await database.prepare(`SELECT name, must_change_password, password_reset_required, emailVerified FROM account
    WHERE role = 'admin' AND status = 'active' AND is_player_approver = 1 ORDER BY name COLLATE NOCASE, id`)
    .all<{ name: string; must_change_password: number; password_reset_required: number; emailVerified: number }>();
  return results.map(user => ({ name: user.name, ready: user.must_change_password === 0 && user.password_reset_required === 0 && user.emailVerified === 1 }));
}

/** The stored answers as the form saved them (validated on the way in), with the payment keys older submissions lack filled in blank. */
const answersOf = (row: { answers_json: string }) => withDefaults(JSON.parse(row.answers_json) as Partial<OnboardingAnswers>);

/** The receipt entry of a submission, or undefined when none is stored. */
function storedFile(filesJson: string): StoredFile | undefined {
  try { return (JSON.parse(filesJson) as StoredFile[])[0]; } catch { return undefined; }
}

/** LIKE pattern for a search term, with the wildcard characters escaped. */
const likePattern = (term: string) => `%${term.toLowerCase().replace(/[\\%_]/g, character => `\\${character}`)}%`;
const SEARCH = `(lower(s.player_email) LIKE ? ESCAPE '\\' OR lower(COALESCE(s.guardian_email, '')) LIKE ? ESCAPE '\\'
  OR lower(trim(COALESCE(json_extract(s.answers_json, '$.firstName'), '') || ' ' || COALESCE(json_extract(s.answers_json, '$.lastName'), ''))) LIKE ? ESCAPE '\\'
  OR lower(COALESCE(json_extract(s.answers_json, '$.program'), '')) LIKE ? ESCAPE '\\')`;

/**
 * The queue shows the price and the reported money from the payments ledger (plan 0037, the same figures as the review page) while the ledger holds a price for the
 * submission, else the answers as typed (the LEDGER_* fragments are in payments-ledger.ts). A submission replaced by a correction had its lines reversed (price 0),
 * so it falls back to its own answers.
 */

/** Review item 8: the "Payments to check" tab (see PAYMENTS_TO_CHECK). */
const PAYMENTS_TO_CHECK_SQL = `(s.flow_version = 2 AND (s.status = 'proof_uploaded' OR (s.status = 'funds_received' AND EXISTS (SELECT 1 FROM plan_payments pp
  WHERE pp.submission_id = s.id AND pp.seq = 2 AND pp.uploaded_at IS NOT NULL AND pp.rejected_at IS NULL AND pp.recorded_at IS NULL))))`;
/** A new-flow row's price (the standard price once a card payment is recorded), recorded total and payment option, as newFlowSummary works them out. */
const NEW_FLOW_MONEY = `(SELECT CASE WHEN EXISTS (SELECT 1 FROM plan_payments pp WHERE pp.submission_id = p.submission_id AND pp.recorded_at IS NOT NULL AND pp.rejected_at IS NULL AND pp.method = 'card')
    THEN p.standard_price_minor ELSE p.bt_price_minor END FROM payment_plans p WHERE p.submission_id = s.id) AS nf_price,
  (SELECT COALESCE(SUM(pp.amount_minor), 0) FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.recorded_at IS NOT NULL AND pp.rejected_at IS NULL) AS nf_paid,
  (SELECT p.payment_option FROM payment_plans p WHERE p.submission_id = s.id) AS nf_option`;

const listQuery = z.object({
  view: z.enum(APPROVAL_VIEW_VALUES).default("pending_review"),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** Submissions of one view, newest first, with search and paging. Also the count of each view for the tabs. */
export async function listApprovals(request: Request, deps: ApprovalDeps) {
  try {
    const denial = await gate(request, deps, "view");
    if (denial instanceof Response) return denial;
    const { user, owner } = denial;
    const parsed = listQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return denied(400, "Invalid request.");
    const { view, q, page, pageSize } = parsed.data;
    const term = q ? likePattern(q) : undefined;
    // A closer's scope is part of every query below: the rows, the total, the tab counts and the repeat count (which must not reveal another closer's submissions of the same email).
    // An on-hold registration anonymised after 180 days (issue #85) is left out of the queue and its counts.
    const scope = ` AND s.purged_at IS NULL${owner ? " AND s.submitted_by_user_id = ?" : ""}`;
    const toCheck = view === PAYMENTS_TO_CHECK;
    const where = `${toCheck ? PAYMENTS_TO_CHECK_SQL : "s.status = ?"}${scope}${term ? ` AND ${SEARCH}` : ""}`;
    const binds: (string | number)[] = [...(toCheck ? [] : [view]), ...(owner ? [owner] : []), ...(term ? [term, term, term, term] : [])];
    const db = deps.database;
    const receiptAllowed = canViewReceipt(user);
    const [{ results }, count, counts, approvers] = await Promise.all([
      db.prepare(`SELECT s.id, s.player_email, s.status, s.submitted_at, json_extract(s.answers_json, '$.firstName') AS first_name, json_extract(s.answers_json, '$.lastName') AS last_name,
          json_extract(s.answers_json, '$.program') AS program, json_extract(s.answers_json, '$.currency') AS currency, json_extract(s.answers_json, '$.totalPrice') AS total_price,
          json_extract(s.answers_json, '$.amountPaid') AS amount_paid, json_extract(s.answers_json, '$.paymentPlan') AS payment_plan, s.files_json,
          ${LEDGER_CURRENCY} AS ledger_currency, ${LEDGER_PRICE} AS ledger_price, ${LEDGER_REPORTED} AS ledger_reported,
          (SELECT COUNT(*) FROM onboarding_submissions o WHERE o.player_email = s.player_email AND o.id <> s.id${owner ? " AND o.submitted_by_user_id = ?" : ""}) AS repeats,
          EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id) AS replaced, s.flow_version, ${NEW_FLOW_MONEY}
        FROM onboarding_submissions s WHERE ${where} ORDER BY s.submitted_at DESC, s.id DESC LIMIT ? OFFSET ?`).bind(...(owner ? [owner] : []), ...binds, pageSize, (page - 1) * pageSize)
        .all<{ id: string; player_email: string; status: RegistrationStatus; submitted_at: string; first_name: string; last_name: string; program: string; currency: string | null; total_price: string | null; amount_paid: string | null;
          payment_plan: string | null; files_json: string; ledger_currency: string | null; ledger_price: number; ledger_reported: number; repeats: number; replaced: number; flow_version: number; nf_price: number | null; nf_paid: number; nf_option: string | null }>(),
      db.prepare(`SELECT COUNT(*) AS n FROM onboarding_submissions s WHERE ${where}`).bind(...binds).first<{ n: number }>(),
      db.prepare(`SELECT s.status, COUNT(*) AS n FROM onboarding_submissions s WHERE 1 = 1${scope} GROUP BY s.status
        UNION ALL SELECT '${PAYMENTS_TO_CHECK}', COUNT(*) FROM onboarding_submissions s WHERE ${PAYMENTS_TO_CHECK_SQL}${scope}`).bind(...(owner ? [owner, owner] : [])).all<{ status: string; n: number }>(),
      // The approver names are for the people who work the queue; a closer is sent none.
      owner ? Promise.resolve(undefined) : currentApprovers(db),
    ]);
    const rows: ApprovalRow[] = results.map(row => {
      const ledger = row.ledger_currency !== null && row.ledger_price > 0, file = receiptAllowed ? storedFile(row.files_json) : undefined;
      // A new-flow registration keeps its money in payment_plans and plan_payments (the same rule as newFlowSummary).
      if (row.flow_version === 2 && row.nf_price !== null) return {
        id: row.id, playerName: applicantName({ firstName: row.first_name ?? "", lastName: row.last_name ?? "" }), playerEmail: row.player_email,
        program: row.program ?? "", submittedAt: row.submitted_at, status: row.status, repeatCount: row.repeats, currency: "EUR", totalPrice: minorToDecimal(row.nf_price),
        amountReported: row.nf_paid > 0 ? minorToDecimal(row.nf_paid) : "", paymentPlan: row.nf_option ?? "", receipt: null,
      };
      return {
        id: row.id, playerName: applicantName({ firstName: row.first_name ?? "", lastName: row.last_name ?? "" }), playerEmail: row.player_email,
        program: row.program ?? "", submittedAt: row.submitted_at, status: row.status, repeatCount: row.repeats,
        currency: ledger ? row.ledger_currency! : row.currency ?? "", totalPrice: ledger ? minorToDecimal(row.ledger_price) : row.total_price ?? "",
        amountReported: ledger ? (row.ledger_reported > 0 ? minorToDecimal(row.ledger_reported) : "") : row.amount_paid ?? "", paymentPlan: row.payment_plan ?? "",
        receipt: file ? { type: file.type, size: file.size } : null,
        // Same rule as My Players: sent back for changes and not already replaced by a corrected form. Rows are the closer's own, so ownership holds.
        ...(owner ? { canResubmit: row.status === "changes_requested" && row.replaced === 0 } : {}),
      };
    });
    const byStatus = Object.fromEntries(APPROVAL_VIEW_VALUES.map(status => [status, 0])) as Record<string, number>;
    for (const row of counts.results) if (row.status in byStatus) byStatus[row.status] = row.n;
    return json({ rows, total: count?.n ?? 0, page, pageSize, counts: byStatus, ...(approvers ? { approvers, approverConfigured: approvers.length > 0 } : {}) }, 200);
  } catch {
    log("player_approvals_list_failed");
    return generic();
  }
}

/**
 * True when a pending guardian submission has a parent email but the location has no Parent Email field, so approval would leave it in D1 only.
 * Reads the field list (cached by the GHL layer). False when there is nothing to send or GHL cannot say, so no false warning is shown.
 */
async function parentEmailFieldMissing(deps: ApprovalDeps, status: ApprovalStatus, answers: OnboardingAnswers): Promise<boolean> {
  if (status !== "pending_review" || answers.respondentRole !== "guardian" || !answers.guardianEmail) return false;
  try { return !parentEmailField(await getContactFields(await deps.ghl())); }
  catch { return false; }
}

/** The newest payment link of a submission as the page shows it (state, times, the optional provider link), or null when none was ever made. */
async function latestLink(db: D1Database, id: string, now: number): Promise<PaymentLinkSummary | null> {
  const link = await db.prepare("SELECT sent_at, send_error, used_at, revoked_at, expires_at, payment_url FROM payment_links WHERE submission_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(id)
    .first<{ sent_at: string | null; send_error: string | null; used_at: string | null; revoked_at: string | null; expires_at: string; payment_url: string | null }>();
  return link ? { state: paymentLinkState(link, now), sentAt: link.sent_at, expiresAt: link.expires_at, usedAt: link.used_at, paymentUrl: link.payment_url } : null;
}

/** One submission: answers in review sections, its repeats and decision history, and what this viewer may do. */
export async function getApproval(request: Request, deps: ApprovalDeps, id: string) {
  try {
    const denial = await gate(request, deps, "view");
    if (denial instanceof Response) return denial;
    const { user, owner } = denial;
    if (!ID.test(id)) return denied(404, "Submission not found.");
    const db = deps.database;
    const row = await db.prepare(`SELECT s.id, s.status, s.version, s.answers_json, s.files_json, s.submitted_at, s.updated_at, s.decided_at, s.decision_reason, s.ghl_contact_id, s.submitted_by_email,
        a.name AS reviewer_name, sb.name AS submitter_name FROM onboarding_submissions s LEFT JOIN account a ON a.id = s.reviewed_by_user_id LEFT JOIN account sb ON sb.id = s.submitted_by_user_id WHERE s.id = ?${owner ? " AND s.submitted_by_user_id = ?" : ""}`).bind(id, ...(owner ? [owner] : []))
      .first<SubmissionRow & { submitted_at: string; updated_at: string; decided_at: string | null; decision_reason: string | null; ghl_contact_id: string | null; reviewer_name: string | null; submitted_by_email: string | null; submitter_name: string | null }>();
    if (!row) return denied(404, "Submission not found.");
    const [repeats, decisions] = await Promise.all([
      db.prepare(`SELECT id, status, submitted_at FROM onboarding_submissions WHERE player_email = (SELECT player_email FROM onboarding_submissions WHERE id = ?) AND id <> ?${owner ? " AND submitted_by_user_id = ?" : ""} ORDER BY submitted_at DESC`)
        .bind(id, id, ...(owner ? [owner] : [])).all<{ id: string; status: ApprovalStatus; submitted_at: string }>(),
      db.prepare(`SELECT d.id, d.decision, d.from_status, d.reason, d.decided_at, d.payment_check, a.name AS actor_name FROM onboarding_decisions d
        LEFT JOIN account a ON a.id = d.actor_user_id WHERE d.submission_id = ? ORDER BY d.decided_at ASC, d.id ASC`).bind(id)
        .all<{ id: string; decision: DecidedStatus; from_status: string; reason: string | null; decided_at: string; payment_check: number | null; actor_name: string | null }>(),
    ]);
    const answers = answersOf(row);
    const file = storedFile(row.files_json);
    const receiptAllowed = canViewReceipt(user);
    // A closer is sent no approver names and the GHL field check is not theirs to see (it only matters to the approval).
    const approvers = owner ? undefined : await currentApprovers(db);
    const parentEmailMissing = owner ? false : await parentEmailFieldMissing(deps, row.status, answers);
    const ledger = summarize(await loadLedger(db, id));
    // The payment link (plan 0067): only an admin sends one here. The newest link's state is shown (never its token), and the button only while a link can still be sent.
    const replaced = (await db.prepare("SELECT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = ?) AS replaced").bind(id).first<{ replaced: number }>())?.replaced === 1;
    const paymentLink: PaymentLinkInfo = { canSend: !owner && canSendPaymentLink({ status: row.status, remainingMinor: linkBalanceMinor(ledger), replaced }), latest: owner ? null : await latestLink(db, id, (deps.now ?? Date.now)()) };
    return json({
      id: row.id, reference: submissionReference(row.id), status: row.status, statusLabel: approvalStatusLabel(row.status), version: row.version,
      submittedAt: row.submitted_at, updatedAt: row.updated_at, decidedAt: row.decided_at, decisionReason: row.decision_reason, reviewer: owner ? null : row.reviewer_name,
      linked: row.ghl_contact_id !== null,
      // Who entered it: an admin since plan 0022; null for older submissions that came from the public form.
      submittedBy: row.submitted_by_email ? { name: row.submitter_name ?? row.submitted_by_email, email: row.submitted_by_email } : null,
      applicantName: applicantName(answers), answers, groups: reviewGroups(answers, ledger), parentEmailMissing,
      receipt: file && receiptAllowed ? { name: file.name, size: file.size, type: file.type } : null,
      hasReceipt: Boolean(file),
      repeats: repeats.results.map(item => ({ id: item.id, reference: submissionReference(item.id), status: item.status, submittedAt: item.submitted_at })),
      decisions: decisions.results.map(item => ({ id: item.id, decision: item.decision, fromStatus: item.from_status, reason: item.reason, actorName: owner ? "Approver" : item.actor_name ?? "Removed account", decidedAt: item.decided_at,
        // The approver's tick that the actual payment was verified (plan 0039); null for older decisions and for a rejection or change request.
        paymentCheck: item.payment_check === 1 ? true : null })),
      canDecide: canDecide(user), canViewReceipt: receiptAllowed, paymentLink, ...(approvers ? { approvers, approverConfigured: approvers.length > 0 } : {}), readOnly: owner !== undefined,
    }, 200);
  } catch {
    log("player_approval_read_failed");
    return generic();
  }
}

/** Private receipt, streamed from R2 to an admin, or to the closer who onboarded the player (another closer's answers 404). Inline, under the file's own name, never cached or stored by a shared cache. */
export async function getReceipt(request: Request, deps: ApprovalDeps, id: string) {
  try {
    const denial = await gate(request, deps, "receipt");
    if (denial instanceof Response) return denial;
    const { owner } = denial;
    if (!ID.test(id)) return denied(404, "Receipt not found.");
    const row = await deps.database.prepare(`SELECT files_json FROM onboarding_submissions WHERE id = ?${owner ? " AND submitted_by_user_id = ?" : ""}`).bind(id, ...(owner ? [owner] : [])).first<{ files_json: string }>();
    const file = row ? storedFile(row.files_json) : undefined;
    if (!file) return denied(404, "Receipt not found.");
    if (!deps.files) { log("receipt_storage_unconfigured"); return denied(503, "The receipt is unavailable right now."); }
    const object = await deps.files.get(file.key);
    if (!object) return denied(404, "Receipt not found.");
    // Only the four receipt types are ever served; anything else falls back to a generic type.
    const type = RECEIPT_TYPES.find(item => item.mime === file.type)?.mime ?? "application/octet-stream";
    return new Response(object.body, {
      headers: {
        "content-type": type, "content-disposition": inlineDisposition(file.name), "content-length": String(object.size),
        "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "frame-ancestors 'self'", "referrer-policy": "no-referrer",
      },
    });
  } catch {
    log("receipt_read_failed");
    return generic();
  }
}

/** A contact this approval created. The caller decides whether it is undone (see undoCreatedContact). */
type CreatedContact = { id: string; config: GhlConfig };

/**
 * The existing contact for this submission: the one with the player's email, else the guardian's email, else the WhatsApp number (issue #83), else none.
 * Reads only. A phone match is handled like a guardian match: the number may be a parent's, so the contact keeps its own name and email.
 */
async function findContact(config: GhlConfig, answers: OnboardingAnswers): Promise<{ id?: string; matchedBy: ContactMatch }> {
  const byPlayer = await findContactByEmail(config, answers.playerEmail);
  if (byPlayer) return { id: byPlayer.id, matchedBy: "player" };
  const byGuardian = answers.guardianEmail ? await findContactByEmail(config, answers.guardianEmail) : undefined;
  if (byGuardian) return { id: byGuardian.id, matchedBy: "guardian" };
  const phone = whatsappNumber(answers);
  const byPhone = phone ? await findContactByPhone(config, phone) : undefined;
  return byPhone ? { id: byPhone.id, matchedBy: "phone" } : { matchedBy: "none" };
}

/**
 * The GHL side of an approval, in order: load the custom fields and look the contact up by player email, parent email, then WhatsApp number (a failure in either stops
 * here, nothing written), update the matched contact or create one with the player email, then add the `pro_pathway` tag.
 * GHL's own upsert is not used, so the location's duplicate rule (which may merge on phone) cannot pick the contact. A custom field GHL refuses is
 * retried once without fields so the approval is not lost. If the tag fails after this approval created the contact, the contact is deleted again.
 */
async function approveInGhl(deps: ApprovalDeps, row: SubmissionRow, created: { current?: CreatedContact }): Promise<{ id: string; created: boolean; config: GhlConfig }> {
  const config = await deps.ghl();
  const fields = await getContactFields(config);
  const answers = answersOf(row);
  const match = await findContact(config, answers);
  const write = async (contact: ReturnType<typeof buildContact>["contact"]): Promise<{ id: string; created: boolean }> => {
    if (!match.id) return { ...(await createContact(config, contact)), created: true };
    await updateContact(config, match.id, contact);
    return { id: match.id, created: false };
  };
  let built = buildContact(answers, fields, { matchedBy: match.matchedBy });
  let result: { id: string; created: boolean };
  try { result = await write(built.contact); }
  catch (error) {
    if (!(error instanceof GhlError) || (error.upstream !== 400 && error.upstream !== 422) || !built.contact.customFields?.length) throw error;
    log("ghl_fields_rejected", { status: error.upstream });
    built = buildContact(answers, fields, { withFields: false, matchedBy: match.matchedBy });
    result = await write(built.contact);
  }
  if (result.created) created.current = { id: result.id, config };
  await updateTags(config, result.id, "add", [APPROVAL_TAG]);
  return { ...result, config };
}

/**
 * Deletes a GHL contact that this approval created, but only when the submission is still pending at the version the approver saw and this
 * request's decision is not recorded. Any other answer, or a failed re-read, skips the delete and is logged; the contact then stays as it is.
 */
async function undoCreatedContact(db: D1Database, id: string, version: number, decisionId: string, contact: CreatedContact) {
  let safe = false;
  try {
    const row = await db.prepare(`SELECT s.status, s.version, (SELECT COUNT(*) FROM onboarding_decisions d WHERE d.id = ?) AS recorded
      FROM onboarding_submissions s WHERE s.id = ?`).bind(decisionId, id).first<{ status: string; version: number; recorded: number }>();
    safe = row !== null && row.status === "pending_review" && row.version === version && row.recorded === 0;
  } catch { safe = false; }
  if (!safe) { log("ghl_undo_skipped", { reason: "not_confirmed_pending" }); return; }
  await deleteContact(contact.config, contact.id).catch(() => log("ghl_undo_failed"));
}

/** Hands a committed approval to the player's account and email. Nothing it does can change the response: a failure is logged by event name only. */
async function afterApproval(deps: ApprovalDeps, decision: string, row: SubmissionRow) {
  if (decision !== "approve" || !deps.afterApproval) return;
  try { const answers = answersOf(row); await deps.afterApproval({ submissionId: row.id, email: answers.playerEmail, answers }); }
  catch { log("player_invite_hook_failed"); }
}

/** Record a decision. Approval writes GHL first; both D1 statements carry the same status and version condition, so a race loses cleanly. */
export async function decideApproval(request: Request, deps: ApprovalDeps, id: string) {
  try {
    const denial = await gate(request, deps, "decide");
    if (denial instanceof Response) return denial;
    const { user } = denial;
    if (!ID.test(id)) return denied(404, "Submission not found.");
    const parsed = decisionSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return denied(400, parsed.error.issues[0]?.message ?? "Invalid request.");
    const { decision, version } = parsed.data;
    // The schema has already required the tick for an approval, so a request without it never reaches the lookup or GHL.
    const paymentCheck = decision === "approve" && parsed.data.paymentCheck === true ? 1 : null;
    const db = deps.database;
    const row = await db.prepare("SELECT id, status, version, answers_json, files_json, flow_version FROM onboarding_submissions WHERE id = ?").bind(id).first<SubmissionRow & { flow_version: number }>();
    if (!row) return denied(404, "Submission not found.");
    // Plan 0108 (item 23): a new-flow registration is never decided here. Its review (proof, Funds received) is the payment plan at /approvals/<id>.
    if (row.flow_version === 2) return denied(409, NEW_FLOW_REFUSED);
    // Duplicate decisions are refused before GHL is touched, so a second approval never writes GHL again.
    if (row.status === "awaiting_payment") return denied(409, "This registration is waiting for the player's payment receipt. It can be decided once the receipt is uploaded.");
    if (row.status !== "pending_review") return denied(409, "This submission has already been decided. Reload to see its status.");
    if (row.version !== version) return denied(409, "This submission changed since you opened it. Reload and review it again.");

    const decisionId = (deps.newId ?? crypto.randomUUID.bind(crypto))();
    let contact: { id: string; created: boolean; config: GhlConfig } | undefined;
    const created: { current?: CreatedContact } = {};
    if (decision === "approve") {
      try { contact = await approveInGhl(deps, row, created); }
      catch (error) {
        if (created.current) await undoCreatedContact(db, id, version, decisionId, created.current);
        const status = error instanceof GhlError && [502, 503, 504].includes(error.status) ? error.status : 502;
        log("player_approval_ghl_failed", { status: error instanceof GhlError ? error.status : 500 });
        return denied(status, error instanceof GhlError ? error.message : "The approval could not be recorded. Try again.");
      }
    }

    const now = deps.now ?? Date.now, decidedAt = new Date(now()).toISOString(), toStatus = DECISION_STATUS[decision];
    const reason = decision === "approve" ? null : (parsed.data.reason ?? "").trim();
    try {
      const results = await db.batch([
        db.prepare(`INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at,ghl_contact_id,payment_check)
          SELECT ?,id,?,'pending_review',?,?,?,?,? FROM onboarding_submissions WHERE id = ? AND status = 'pending_review' AND version = ?`)
          .bind(decisionId, toStatus, reason, user.id, decidedAt, contact?.id ?? null, paymentCheck, id, version),
        db.prepare(`UPDATE onboarding_submissions SET status = ?, version = version + 1, updated_at = ?, decided_at = ?, reviewed_by_user_id = ?, decision_reason = ?,
          ghl_contact_id = COALESCE(?, ghl_contact_id) WHERE id = ? AND status = 'pending_review' AND version = ?`)
          .bind(toStatus, decidedAt, decidedAt, user.id, reason, contact?.id ?? null, id, version),
        // Read-only GHL (staging): list the approved player from the submission, as no import or sync ever will. A no-op for a real contact ID.
        ...(decision === "approve" && contact?.id.startsWith("skipped-") ? [addPortalOnlyPlayer(db, id)] : []),
      ]);
      if (results[1].meta.changes !== 1) throw new Error("decision lost");
    } catch (error) {
      // The batch may have committed even though the call failed (for example the response was lost). Only this request's own decision row says so.
      let recorded: boolean | undefined;
      try { recorded = (await db.prepare("SELECT id FROM onboarding_decisions WHERE id = ?").bind(decisionId).first()) !== null; }
      catch { recorded = undefined; }
      if (recorded === true) { await afterApproval(deps, decision, row); return json({ ok: true, status: toStatus, statusLabel: approvalStatusLabel(toStatus), version: row.version + 1 }, 200); }
      if (recorded === undefined) {
        // Unknown state: leave GHL as it is (the retry is safe) and tell the approver to check.
        log("player_approval_state_unknown", { decision });
        if (contact?.created) log("ghl_undo_skipped", { reason: "state_unknown" });
        return denied(500, "The decision may not have been recorded. Reload to check its status before trying again.");
      }
      // Another request decided this submission first. That decision (and any contact it wrote) is not ours to undo.
      if (error instanceof Error && error.message === "decision lost") {
        if (contact?.created) log("ghl_undo_skipped", { reason: "decided_elsewhere" });
        return denied(409, "This submission has already been decided. Reload to see its status.");
      }
      // This batch failed and recorded nothing: undo the contact this approval created, but only if the submission is still pending.
      if (contact?.created) await undoCreatedContact(db, id, version, decisionId, contact);
      log("player_approval_record_failed", { decision });
      return denied(500, "The decision could not be recorded. Reload and check the status before trying again.");
    }
    await afterApproval(deps, decision, row);
    return json({ ok: true, status: toStatus, statusLabel: approvalStatusLabel(toStatus), version: row.version + 1 }, 200);
  } catch {
    log("player_approval_decision_failed");
    return generic();
  }
}

/** Submissions waiting for a decision, for the sidebar badge. Null when the count cannot be read (the badge is then left out). */
export async function pendingApprovalCount(database: D1Database): Promise<number | null> {
  try {
    const row = await database.prepare("SELECT COUNT(*) AS n FROM onboarding_submissions WHERE status = 'pending_review'").first<{ n: number }>();
    return row?.n ?? 0;
  } catch { return null; }
}

/**
 * POST /api/approvals/<id>/payment-link: an admin sends (or sends again) the payment link from the review page. Same checks as the other Approvals routes (same origin, a session, an
 * admin: a closer's Approvals view is read only and gets 403). Body: `{ paymentUrl? }`, https only. The send itself is `sendLink` (payment-links.ts), the same function the player page uses.
 */
export async function sendApprovalPaymentLink(request: Request, deps: ApprovalDeps, id: string, issue: () => Promise<IssueDeps>) {
  try {
    const denial = await gate(request, deps, "send");
    if (denial instanceof Response) return denial;
    const { user } = denial;
    if (!ID.test(id)) return denied(404, "Submission not found.");
    const body = parseSendBody(await request.json().catch(() => ({})));
    if (!body.ok) return body.response;
    const target = await loadLinkTarget(deps.database, id);
    if (!target) return denied(404, "Submission not found.");
    return await sendLink(issue, { userId: user.id, target, paymentUrl: body.url });
  } catch {
    log("payment_link_approvals_failed");
    return denied(500, "The payment link could not be sent. Try again.");
  }
}

/** The profile band of the CV review page: the contact's newest registration, in the shape `ApprovalHeader` takes. Undefined when the contact has none. */
export async function readProfileForContact(db: D1Database, contactId: string) {
  const row = await db.prepare(`SELECT s.id, s.status, s.version, s.answers_json, s.files_json, s.submitted_at, s.ghl_contact_id, s.submitted_by_email, sb.name AS submitter_name
      FROM onboarding_submissions s LEFT JOIN account sb ON sb.id = s.submitted_by_user_id WHERE s.ghl_contact_id = ? ORDER BY s.submitted_at DESC LIMIT 1`).bind(contactId)
    .first<SubmissionRow & { submitted_at: string; ghl_contact_id: string | null; submitted_by_email: string | null; submitter_name: string | null }>();
  if (!row) return undefined;
  const answers = answersOf(row), ledger = summarize(await loadLedger(db, row.id));
  return {
    applicantName: applicantName(answers), groups: reviewGroups(answers, ledger), reference: submissionReference(row.id), submittedAt: row.submitted_at,
    submittedBy: row.submitted_by_email ? { name: row.submitter_name ?? row.submitted_by_email, email: row.submitted_by_email } : null,
    linked: row.ghl_contact_id !== null, status: row.status, statusLabel: approvalStatusLabel(row.status),
  };
}
