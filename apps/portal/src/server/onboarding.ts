import { MAX_ANSWERS_BYTES, MAX_REQUEST_BYTES, submissionReference, validateAll } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import type { ApprovalNotice } from "@/lib/approval-notice";
import { parseMinor } from "@/lib/payments";
import { canOnboard } from "@/lib/hubs";
import { approvalStatusLabel } from "@/lib/player-approvals";
import { stagingEmailAllowed, STAGING_EMAIL_MESSAGE } from "@/lib/mail-guard";
import type { AppEnvironment } from "@/lib/version";
import type { ApprovalStatus } from "@/lib/player-approvals";
import { requireSameOrigin } from "./security";
import { consentStatement } from "./privacy-consent";
import { openingLedger, postEntries } from "./payments-ledger";
import type { OpeningLedger } from "./payments-ledger";
import { PACKAGE_PROGRAM, todayIn, validateSetup } from "@/lib/payment-plan";
import { payerContactPatch } from "@/lib/registration";
import type { Setup, SetupPlayer } from "@/lib/payment-plan";
import { bookFor } from "./price-book";
import { takeRates } from "./fx-rates";
import { lockWithFixedPrices } from "./fixed-prices";
import type { FxSource } from "./fx-rates";
import type { LockedRates } from "@/lib/fx";
import { activatePlan, alertReviewers, loadPlan, planStatements } from "./payment-flow";
import { listLines } from "./line-library";
import { resolveStory } from "./case-studies";
import type { FlowDeps } from "./payment-flow";
import { can } from "@/lib/permissions";
import { notifyOnboarded, onboardedPayment } from "./onboarded-notice";

/**
 * The Player Details submission (plan 0022; closers added by plan 0026; receipt removed by plan 0067): multipart with the answers (a JSON string) and, for a correction, `from`. There is no file:
 * the player uploads their own receipt from the payment link (payment-links.ts), so a new submission is saved as `awaiting_payment` and the approvers are told only when the receipt arrives.
 * Checks, in order: same origin (403), an active session (401), an admin or closer who has finished the first password change (403), a per-account rate limit (D1),
 * a body cap enforced on the bytes actually received, and strict validation.
 * The row is written with the submitting account. The same batch posts the opening ledger entries (plan 0037): the price and the amount reported as paid (unverified), and for a correction it moves the
 * replaced submission's unverified lines and revokes the payment link that submission still had open.
 * One registration per player (plan 0039): an awaiting, pending or approved submission with the same email (case-insensitive, a plus-alias is a different address) that no correction has replaced
 * refuses a new one with a 409 that names its status and the closer who sent it; a rejected or sent-back one does not. The check is read once before anything is saved, and the insert
 * itself is conditional on it (D1 runs a batch as one transaction), so two requests racing for the same player cannot both be saved.
 * Issue #689: a new registration (not a correction) also writes one bell notice for every other active admin, after the save and best effort (onboarded-notice.ts).
 * Nothing is sent to GHL here and the player is not admitted: a submission reaches GHL only when the approver approves it (see player-approvals.ts).
 * Everything the client may see is generic; details go to the log without answers or personal data.
 */
export const RATE_LIMIT = 60, RATE_WINDOW_SECONDS = 60 * 60;

/** The signed-in account, as far as this handler needs it. */
export type OnboardingActor = { id: string; email: string; role: string; status: string; mustChangePassword: boolean; /** Shown in the approvers' email and the duplicate message; the email stands in when absent. */ name?: string };

export type OnboardingDeps = {
  database: D1Database;
  /** Where this runs: staging refuses real addresses. A test or caller that leaves it out is a local run. */
  environment?: AppEnvironment;
  /** The signed-in account for this request, or null without a valid session. */
  session: (request: Request) => Promise<OnboardingActor | null>;
  now?: () => number;
  newId?: () => string;
  /** Emails the Player Approvers that a fully paid registration waits for review (issue #84). Must not throw. */
  notifier?: (notice: Omit<ApprovalNotice, "baseUrl">) => Promise<void>;
  /** Hands the notification to the runtime to finish after the response (`ctx.waitUntil`). Without it the handler waits for the notifier. */
  defer?: (work: Promise<unknown>) => void;
  /** The new payment flow is switched on (plan 0108, item 13): a new registration (not a correction) carries a `setup` part and is saved with flow_version 2. */
  newFlow?: boolean;
  /** What the new flow's activation needs (mail, base URL, time zone). Read only for a new-flow save. */
  flowDeps?: () => Promise<FlowDeps>;
  /** Issue #175: the exchange rates locked on a new-flow offer (Airwallex in the Worker). Left out (tests only), the admin's fx: settings are locked instead (issue #180). */
  fx?: FxSource;
  /** BUSINESS_TIME_ZONE, for the setup's "not in the past" checks. */
  zone?: string;
};

/**
 * Paid in full on the form (issue #84): Full plan and the amount paid covers the price. Such a registration needs no payment link or receipt, so it is saved as
 * Pending Approval and the approvers check the payment and decide. Anything else waits for the player's receipt as before.
 */
export function paidInFull(answers: Pick<OnboardingAnswers, "paymentPlan" | "totalPrice" | "amountPaid">): boolean {
  const price = parseMinor(answers.totalPrice), paid = parseMinor(answers.amountPaid);
  return answers.paymentPlan === "full" && price !== undefined && price > 0 && paid !== undefined && paid >= price;
}

const json = (body: Record<string, unknown>, status: number, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const generic = (status: number, error = "The application could not be sent. Check the form and try again.") => json({ error }, status);
/** The only parts a submission may carry. Anything else is not our form (a `receipt` part included: the player uploads that). `from` is the submission being corrected (plan 0031). */
const FORM_PARTS = new Set(["answers", "from", "setup"]);
const SUBMISSION_ID = /^[A-Za-z0-9-]{1,64}$/;
const fail = (stage: string, status: number) => console.error(JSON.stringify({ event: "onboarding_failed", stage, status }));

export async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/** A submission that stops a new one for the same player: awaiting payment, pending or approved, and not replaced by a correction (`resubmitted_from` points at it). */
const BLOCKING = "lower(s.player_email) = ? AND s.status IN ('awaiting_payment', 'pending_review', 'approved', 'proof_uploaded', 'card_requested', 'card_link_sent', 'funds_received') AND NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)";
export type Duplicate = { id: string; status: ApprovalStatus; /** The closer (or admin) who submitted it; empty for a row from the old public form. */ closer: string };

/** The newest submission that blocks a new one for this player email, or null. Pass the email as given: it is lower-cased here. */
export async function findDuplicate(database: D1Database, playerEmail: string): Promise<Duplicate | null> {
  return database.prepare(`SELECT s.id, s.status, COALESCE(c.name, s.submitted_by_email, '') AS closer FROM onboarding_submissions s LEFT JOIN account c ON c.id = s.submitted_by_user_id
    WHERE ${BLOCKING} ORDER BY s.submitted_at DESC, s.id DESC LIMIT 1`).bind(playerEmail.toLowerCase()).first<Duplicate>();
}

/** The 409 for a duplicate: the status and the closer for everyone, the reference and the review page only for admins (a closer cannot open it). */
function duplicateResponse(duplicate: Duplicate, actor: OnboardingActor) {
  const label = approvalStatusLabel(duplicate.status), closer = duplicate.closer || "the public form", admin = can(actor, "registrations.all");
  const error = `This player is already registered: the registration with this email is ${label}, submitted by ${closer}. It cannot be submitted again.`;
  return json({ error, duplicate: { status: duplicate.status, statusLabel: label, closer, ...(admin ? { reference: submissionReference(duplicate.id), reviewPath: `/approvals/${duplicate.id}` } : {}) } }, 409);
}

/**
 * Count this request against the signed-in admin for the current hour, in the bucket of `scope`. True when it is within `limit`.
 * The count and the sweep of expired buckets go in one batch: one D1 round trip (issue #660, the pay page).
 */
export async function withinRateLimit(database: D1Database, adminId: string, now = Date.now(), scope = "onboarding-admin", limit = RATE_LIMIT): Promise<boolean> {
  const seconds = Math.floor(now / 1000), bucket = await digest(`${scope}:${adminId}:${Math.floor(seconds / RATE_WINDOW_SECONDS)}`);
  const [counted] = await database.batch([
    database.prepare("INSERT INTO auth_rate_limits(bucket,attempts,expires_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts").bind(bucket, seconds + RATE_WINDOW_SECONDS),
    database.prepare("DELETE FROM auth_rate_limits WHERE expires_at<?").bind(seconds),
  ]);
  const row = counted.results[0] as { attempts: number } | undefined;
  return (row?.attempts ?? limit + 1) <= limit;
}

/**
 * Read the body, giving up as soon as more than `limit` bytes arrive: the declared length is only a claim, so this is what enforces the cap.
 * Issue #334: a fetched `Response` too (the pre-call CV PDF), so it takes anything with a body.
 */
export async function readCapped(request: Pick<Request, "body">, limit: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) { await reader.cancel().catch(() => undefined); return undefined; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function readForm(request: Request, contentType: string): Promise<FormData | "too_large" | "invalid"> {
  const bytes = await readCapped(request, MAX_REQUEST_BYTES);
  if (!bytes) return "too_large";
  try { return await new Response(bytes, { headers: { "content-type": contentType } }).formData(); }
  catch { return "invalid"; }
}

/** Issue #173: the player's contact details from the sent answers, for "Player is paying". */
function playerOf(answers: unknown): SetupPlayer {
  const a = (typeof answers === "object" && answers !== null ? answers : {}) as Record<string, unknown>, str = (key: string) => (typeof a[key] === "string" ? (a[key] as string).trim() : "");
  return { firstName: str("firstName"), lastName: str("lastName"), email: str("playerEmail").toLowerCase(), phoneCountry: str("phoneCountry"), whatsappNational: str("whatsappNational") };
}
export async function handleOnboarding(request: Request, deps: OnboardingDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  try { requireSameOrigin(request); } catch { return generic(403, "Forbidden."); }
  // Hiding the tab is not protection: every request is checked here. Failed checks answer before the body is read.
  let actor: OnboardingActor | null;
  try { actor = await deps.session(request); } catch { fail("session", 500); return generic(500, "The application could not be sent. Try again."); }
  if (!actor || actor.status !== "active") return generic(401, "Sign in required.");
  if (!canOnboard(actor.role) || actor.mustChangePassword) return generic(403, "Only admins and closers can onboard players.");
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) return generic(400);
  const length = Number(request.headers.get("content-length"));
  if (!request.headers.get("content-length") || !Number.isFinite(length)) return generic(411, "The request needs a length.");
  if (length > MAX_REQUEST_BYTES) return generic(413, "The request is too large.");

  try {
    if (!(await withinRateLimit(deps.database, actor.id, now()))) return json({ error: "Too many attempts. Try again later." }, 429, { "retry-after": String(RATE_WINDOW_SECONDS) });
  } catch { fail("rate_limit", 500); return generic(500, "The application could not be sent. Try again."); }

  const form = await readForm(request, contentType);
  if (form === "too_large") return generic(413, "The request is too large.");
  if (form === "invalid") return generic(400);
  const keys = [...form.keys()];
  if (keys.some(key => !FORM_PARTS.has(key)) || new Set(keys).size !== keys.length) return generic(400);

  const rawAnswers = form.get("answers");
  let parsed: unknown;
  try {
    if (typeof rawAnswers !== "string" || rawAnswers.length > MAX_ANSWERS_BYTES) return generic(400);
    parsed = JSON.parse(rawAnswers);
  } catch { return generic(400); }
  // The new flow (plan 0108) applies to a new registration only: a correction of an old registration finishes through the old path (item 13).
  const v2 = deps.newFlow === true && form.get("from") === null, rawSetup = form.get("setup");
  if (!v2 && rawSetup !== null) return generic(400);
  let setup: Setup | undefined, parsedSetup: unknown, story: Awaited<ReturnType<typeof resolveStory>> = null;
  if (v2) {
    try { if (typeof rawSetup !== "string" || rawSetup.length > MAX_ANSWERS_BYTES) return generic(400); parsedSetup = JSON.parse(rawSetup); } catch { return generic(400); }
    // The program follows the package (the setup form has no program field), so the shared answer rules still hold.
    const chosen = typeof parsedSetup === "object" && parsedSetup !== null ? PACKAGE_PROGRAM[String((parsedSetup as Record<string, unknown>).package)] : undefined;
    if (typeof parsed === "object" && parsed !== null) parsed = { ...parsed, program: chosen ?? "", ...payerContactPatch(parsedSetup) };
  }
  const checked = validateAll(parsed);
  if (v2) {
    // Issue #174: the price is resolved against the signed-in account's own Price Book list; a row from another list, or any price typed in the browser, is not read.
    let book;
    try { book = await bookFor(deps.database, actor); } catch { fail("price_book", 500); return generic(500, "The application could not be sent. Try again."); }
    // Issue #200: the Line library writes the letter opening again when the closer's text is blank (the saved text is what the letter prints).
    let lines;
    try { lines = await listLines(deps.database); } catch { fail("line_library", 500); return generic(500, "The application could not be sent. Try again."); }
    const checkedSetup = validateSetup(parsedSetup, todayIn(deps.zone ?? "Asia/Manila", now()), now(), playerOf(parsed), book, lines);
    if (!checkedSetup.ok || !checked.ok) return json({ error: "Check the form and try again.", fields: { ...(checked.ok ? {} : checked.errors), ...(checkedSetup.ok ? {} : checkedSetup.errors) } }, 400);
    setup = checkedSetup.setup;
    // Issue #152, rows 17 and 18: the chosen story must be one of the allowed choices for this route and package, with an https link; it is copied onto the plan.
    try { story = await resolveStory(deps.database, setup.letter.route, setup.package, setup.letter.caseStudy); } catch { return generic(500); }
    if (story === undefined) return json({ error: "Check the form and try again.", fields: { caseStudy: "Choose one of the case studies listed, or No case study." } }, 400);
  }
  if (!checked.ok) return json({ error: "Check the form and try again.", fields: checked.errors }, 400);
  // A new-flow registration keeps the answers' shape: the program follows the package, and the old payment fields stay empty (the plan row holds the money).
  const answers = setup ? { ...checked.answers, program: PACKAGE_PROGRAM[setup.package], currency: "EUR", totalPrice: "", paymentPlan: "", amountPaid: "", paymentDate: "", paymentNotes: "" } : checked.answers;
  // Staging's submissions stay made up (plan 0081): a real contact can be viewed there but not onboarded. Refused before any row or file is written.
  if (!stagingEmailAllowed(deps.environment ?? "local", answers.playerEmail) || (answers.guardianEmail && !stagingEmailAllowed(deps.environment ?? "local", answers.guardianEmail))) return json({ error: STAGING_EMAIL_MESSAGE }, 400);

  // A correction names the submission the approver sent back. It must be this account's own, still waiting for changes, and not corrected already.
  let replaces: string | null = null;
  const from = form.get("from");
  if (from !== null) {
    if (typeof from !== "string" || !SUBMISSION_ID.test(from)) return generic(400);
    try {
      const original = await deps.database.prepare("SELECT id FROM onboarding_submissions s WHERE s.id = ? AND s.submitted_by_user_id = ? AND s.status = 'changes_requested' AND NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)").bind(from, actor.id).first();
      if (!original) return generic(409, "That application can no longer be corrected.");
    } catch { fail("resubmit_lookup", 500); return generic(500, "The application could not be sent. Try again."); }
    replaces = from;
  }

  // One registration per player: a pending or approved one for this email refuses the new one before anything is stored (the insert below repeats the check atomically).
  try {
    const duplicate = await findDuplicate(deps.database, answers.playerEmail);
    if (duplicate) return duplicateResponse(duplicate, actor);
  } catch { fail("duplicate_lookup", 500); return generic(500, "The application could not be sent. Try again."); }
  // Issue #175: the Airwallex rates for every currency FXP can receive are taken now and locked on the offer. A failure stops the offer; there is no stored or guessed fallback.
  let fxRates: LockedRates | null = null;
  if (setup && deps.fx) {
    const taken = await takeRates(deps.fx);
    if (!taken.ok) return json({ error: taken.error }, 503);
    fxRates = taken.locked;
    // Issue #257: each currency switched to fixed price uses the Price Book row's fixed amounts (a custom amount or Custom schedule keeps the live rate). The letter send refreshes it.
    try {
      fxRates = await lockWithFixedPrices(deps.database, fxRates, { price_row_id: setup.priceRow?.id ?? null, price_override: setup.override ? 1 : 0, bt_price_minor: setup.price.btMinor, standard_price_minor: setup.price.standardMinor, saving_minor: setup.price.savingMinor,
        split_first_minor: setup.split?.firstMinor ?? null, split_second_minor: setup.split?.secondMinor ?? null });
    } catch { fail("fixed_prices", 500); return generic(500, "The application could not be sent. Try again."); }
  }

  const id = (deps.newId ?? (() => crypto.randomUUID()))(), reference = submissionReference(id);
  // The opening ledger entries are planned before anything is written, so a correction that cannot move its payments stores nothing.
  const at = new Date(now()).toISOString();
  let ledger: OpeningLedger;
  try { ledger = setup ? { ok: true, entries: [], after: [], plan: undefined as never } : await openingLedger(deps.database, { submissionId: id, answers, actorUserId: actor.id, at, replaces, newId: () => crypto.randomUUID() }); }
  catch { fail("ledger_plan", 500); return generic(500, "The application could not be sent. Try again."); }
  if (!ledger.ok) return generic(409, ledger.message);

  // The insert only happens while no awaiting, pending or approved submission exists for this player. A request that lost a race for the same player inserts nothing, and the
  // ledger lines behind it then fail on their foreign key, so the whole batch is rolled back: either way the new row is missing and the other submission is looked up again.
  let raced = false;
  const status = !setup && paidInFull(answers) ? "pending_review" : "awaiting_payment";
  const saved = async () => (await deps.database.prepare("SELECT 1 AS found FROM onboarding_submissions WHERE id = ?").bind(id).first()) !== null;
  try {
    const insert = deps.database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,guardian_email,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,resubmitted_from,flow_version)
      SELECT ?,?,?,?,?,?,?,'[]',?,1,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM onboarding_submissions s WHERE ${BLOCKING})`)
      .bind(id, at, at, at, answers.playerEmail, answers.guardianEmail || null, JSON.stringify(answers), status, actor.id, actor.email, replaces, setup ? 2 : 1, answers.playerEmail.toLowerCase());
    // The new flow's plan row and its first event go in the same batch, only when the submission did (plan 0108).
    const plan = setup ? await planStatements(deps.database, { submissionId: id, setup, story: story ?? null, at, actorId: actor.id, fxRates }) : [];
    // A correction replaces the submission it names, so a payment link that one still had open stops working (only once the new row exists).
    const revoke = replaces ? [deps.database.prepare("UPDATE payment_links SET revoked_at = ? WHERE submission_id = ? AND used_at IS NULL AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ?)").bind(at, replaces, id)] : [];
    // Issue #279: the closer's privacy tick, with the policy version and the time, only when the submission went in.
    const consent = consentStatement(deps.database, { kind: "closer_tick", at, actorId: actor.id, submissionId: id, respondent: answers.respondentRole === "guardian" ? "guardian" : "player",
      onlyIf: { sql: "EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ?)", binds: [id] } });
    const posted = await postEntries(deps.database, ledger.entries, { before: [insert, ...plan, consent], after: [...ledger.after, ...revoke] });
    if (posted.conflict) throw new Error("ledger conflict");
    // The batch went through. Only a refused insert with no ledger line behind it leaves no row; a read that cannot say is taken as "saved", because the batch did commit.
    raced = !(await saved().catch(() => true));
    // A payment the price had no room for (an amount above the price) is left out of the ledger; the answers keep what was typed.
    if (!raced && posted.posted.some(done => !done)) console.error(JSON.stringify({ event: "onboarding_ledger_entry_skipped" }));
  } catch {
    // Not saved and another submission now blocks this player: the race was lost. Anything else (or a failed lookup) is a plain failure.
    try { raced = !(await saved()) && (await findDuplicate(deps.database, answers.playerEmail)) !== null; } catch { raced = false; }
    if (!raced) { fail("database", 500); return generic(500, "The application could not be sent. Try again later."); }
  }
  if (raced) {
    fail("duplicate_race", 409);
    const duplicate = await findDuplicate(deps.database, answers.playerEmail).catch(() => null);
    return duplicate ? duplicateResponse(duplicate, actor) : generic(409, "Another registration for this player was saved at the same moment. Check the dashboard and try again.");
  }
  // Issue #689: every other active admin gets a bell notice for a new registration (a correction sends none). In-app only, best effort, after the save.
  if (replaces === null) {
    const noticing = notifyOnboarded(deps.database, { submissionId: id, playerName: `${answers.firstName} ${answers.lastName}`.trim(), submitter: { id: actor.id, name: actor.name?.trim() || actor.email }, status, payment: onboardedPayment(answers, status, setup), at });
    if (deps.defer) deps.defer(noticing); else await noticing;
  }
  // New flow (plan 0108): a default setup sends the letter, the account and the set-password link now; a non-default split waits and the funds reviewers are alerted (item 4).
  if (setup && deps.flowDeps) {
    const flowDeps = deps.flowDeps, custom = setup.custom;
    const work = (async () => {
      const flow = await flowDeps();
      if (!custom) { await activatePlan(flow, id); return; }
      const saved = await loadPlan(flow.database, id);
      if (saved) await alertReviewers(flow, saved, "split");
    })().catch(() => fail("payment_flow_after_save", 0));
    if (deps.defer) deps.defer(work); else await work;
  }
  // A registration waiting for its receipt is announced by the payment link's upload (payment-links.ts). One paid in full is announced now, after the save.
  if (status === "pending_review" && deps.notifier) {
    const sending = deps.notifier({ submissionId: id, answers: JSON.parse(JSON.stringify(answers)), closer: actor.name?.trim() || actor.email, resubmitted: replaces !== null }).catch(() => fail("notify", 0));
    if (deps.defer) deps.defer(sending); else await sending;
  }
  return json({ ok: true, reference, id }, 200);
}
