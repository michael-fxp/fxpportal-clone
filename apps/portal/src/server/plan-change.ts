import { can } from "@/lib/permissions";
import { euro, packageLabel, planTotalMinor, todayIn, validatePlanChange } from "@/lib/payment-plan";
import { amountOk, normalizeAmount } from "@/lib/onboarding";
import type { PlanChange } from "@/lib/payment-plan";
import { windowsText } from "@/lib/pathway";
import { offerDeadlineDay } from "@/lib/letter-fields";
import type { LetterSnapshot } from "@/lib/letter-fields";
import { letterFileName } from "@/lib/letter-file-name";
import { packageUpgradedMail, updatedLetterMail, updatedPaymentText } from "@/lib/payment-flow-mail";
import type { LockedRates } from "@/lib/fx";
import { pdfBase64 } from "./acceptance-letter";
import { offerTargets } from "./event-mails";
import { lockWithFixedPrices } from "./fixed-prices";
import { sendOnce } from "./mail-once";
import type { MailGuard } from "./mail-once";
import { APPROVER_ONLY, agreedFirstDue, isFundsApprover, dueOf, eurTolerance, fullToSplitChange, letterSender, loadPlan, nameOf, readTolerance, scheduleOf, sendLogged, signedEuro, staffReview, versionLetter } from "./payment-flow";
import type { FlowDeps, PlanRow } from "./payment-flow";
import { bookFor } from "./price-book";
import { canWithSettings } from "./permissions";
import { requireSameOrigin } from "./security";

/**
 * Issue #337, PR D (PRD "Email redesign (Black Card)", section 8, "Email 27 needs a new staff action"; Senior Developer decisions 10 and 11): a closer (their own plan) or an admin
 * changes the program, the payment option and the amounts of a plan before payment, on /approvals/[id].
 *
 * - Allowed only in Awaiting payment with no proof and no recorded part (decision 11): 409 otherwise, and in the card statuses. A closer changing another closer's plan: 403.
 * - One guarded batch: the `plan_changed` event is the claim and goes in only while the plan is as this request read it (submission version) and still unpaid with no proof. It adds
 *   the plan version (version 1 is the plan before its first change, with the letter already stored), updates the plan, and bumps the submission version.
 * - Then the version's letter PDF is drawn and stored under its own key (`versionLetter`); the earlier PDFs stay, and the current letter moves to the newest.
 * - Email 27 goes only after both are saved, with the new PDF, once per version and recipient (server/mail-once.ts), to the player and the payer or parent, deduped. The claim's
 *   guard re-checks that this version is still the newest, has its letter, and that no payment or proof came in.
 *
 * The offer deadline and the payment reference never change. Issue #359: saving a change closes the player's open plan change request (a `plan_change_request` payment task).
 *
 * Issue #363 (R2 §5.2): a change from paying in full to a split waits for the funds approver (`plan_change_approvals`), who sees the old and the new total; approve saves it as
 * the next version, decline keeps the plan and tells the closer. Each new version voids the earlier ones (`plan_versions.voided_at`, and a `letter_voided` evidence line).
 * After a payment or a proof no change is possible here (Two to One Window, or full to split after paying, are handled by the team under the Terms of Service).
 */

const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const iso = (ms: number) => new Date(ms).toISOString();
const ID = /^[A-Za-z0-9-]{1,64}$/;

export const PLAN_CHANGE_CLOSED = "This plan can't change now: a payment or a proof came in, or the plan is no longer waiting for payment. Reload the page.";
export const PLAN_CHANGE_STALE = "This plan changed since you opened it. Reload the page and try again.";
export const PLAN_CHANGE_NOT_OWNER = "Only the closer who onboarded this player, or an admin, can change this plan.";
export const PLAN_CHANGE_CUSTOM = "A custom price or a Custom plan needs a funds reviewer. Ask one to make this change.";
export const PLAN_CHANGE_SAME = "Nothing changed. Choose a different price, payment option or amount.";

type Staff = { id: string; role: string; status: string; mustChangePassword?: boolean | null; hubs?: readonly string[] | null };

/** What a version holds: the program, the windows, the payment option and the amounts, and where the price came from. */
export type VersionValues = {
  package: string; windows: string; paymentOption: string; btPriceMinor: number; standardPriceMinor: number; savingMinor: number; splitFirstMinor: number | null; splitSecondMinor: number | null;
  schedule: { amountMinor: number; dueOn: string }[] | null; priceRowId: string | null; priceList: string | null; custom: boolean;
};
const valuesOfPlan = (plan: PlanRow): VersionValues => ({
  package: plan.package, windows: plan.windows, paymentOption: plan.payment_option, btPriceMinor: plan.bt_price_minor, standardPriceMinor: plan.standard_price_minor, savingMinor: plan.saving_minor,
  splitFirstMinor: plan.split_first_minor, splitSecondMinor: plan.split_second_minor, schedule: scheduleOf(plan), priceRowId: plan.price_row_id, priceList: plan.price_list_name,
  custom: plan.split_custom === 1 || plan.price_override === 1,
});
const valuesOfChange = (change: PlanChange, windows: string): VersionValues => ({
  package: change.package, windows, paymentOption: change.paymentOption, btPriceMinor: change.price.btMinor, standardPriceMinor: change.price.standardMinor, savingMinor: change.price.savingMinor,
  splitFirstMinor: change.split?.firstMinor ?? null, splitSecondMinor: change.split?.secondMinor ?? null, schedule: change.schedule, priceRowId: change.priceRow.id, priceList: change.priceRow.listName,
  custom: change.custom,
});
/** The event log's short form of a version: program, payment and investment, as staff read them. */
const summary = (values: VersionValues) => ({
  program: packageLabel(values.package), windows: values.windows,
  payment: updatedPaymentText({ paymentOption: values.paymentOption, btPriceMinor: values.btPriceMinor, splitFirstMinor: values.splitFirstMinor, splitSecondMinor: values.splitSecondMinor, schedule: values.schedule }),
  investment: euro(planTotalMinor(values)), priceList: values.priceList,
});
const sameValues = (a: VersionValues, b: VersionValues) => JSON.stringify({ ...a, priceList: null }) === JSON.stringify({ ...b, priceList: null });

/**
 * The plan versions on /approvals/[id], newest first: the number, when, by whom, the short form and whether its letter PDF is stored. Issue #363: the newest version is the current
 * letter; every earlier one is voided (`voided_at`, set when a newer version is saved).
 */
export type PlanVersionView = { version: number; at: string; by: string; current: boolean; voided: boolean; letterStored: boolean; program: string; payment: string; investment: string };
type VersionRow = { version: number; values_json: string; letter_key: string | null; changed_at: string; who: string; voided_at: string | null };
export async function planVersions(database: D1Database, submissionId: string): Promise<PlanVersionView[]> {
  const { results } = await database.prepare(`SELECT v.version, v.values_json, v.letter_key, v.changed_at, v.voided_at, COALESCE(a.name, a.email, v.changed_by) AS who FROM plan_versions v
    LEFT JOIN account a ON a.id = v.changed_by WHERE v.submission_id = ? ORDER BY v.version DESC`).bind(submissionId).all<VersionRow>()
    .catch(() => ({ results: [] as VersionRow[] }));
  const newest = results[0]?.version ?? null;
  return results.map(row => {
    let values: Partial<VersionValues> = {};
    try { values = JSON.parse(row.values_json) as VersionValues; } catch { /* shown empty */ }
    const short = values.package ? summary(values as VersionValues) : { program: "", payment: "", investment: "" };
    return { version: row.version, at: row.changed_at, by: row.who, current: row.version === newest, voided: row.version !== newest, letterStored: !!row.letter_key,
      program: short.program, payment: short.payment, investment: short.investment };
  });
}

/**
 * Issue #363: in a version's save batch, after the claim `eventId`: every earlier version not yet voided is voided now, and the evidence log says so ("Letter version 1 voided.
 * Version 2 is the current letter.").
 */
function voidStatements(database: D1Database, input: { id: string; version: number; at: string; actor: string }, eventId: string): D1PreparedStatement[] {
  const claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
  const summaryText = `Letter version ${input.version - 1} voided. Version ${input.version} is the current letter.`;
  return [
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'letter_voided',?,? WHERE ${claimed}`)
      .bind(crypto.randomUUID(), input.id, input.at, input.actor, JSON.stringify({ voided: input.version - 1, current: input.version, summary: summaryText }), eventId),
    database.prepare(`UPDATE plan_versions SET voided_at = ? WHERE submission_id = ? AND version < ? AND voided_at IS NULL AND ${claimed}`).bind(input.at, input.id, input.version, eventId),
  ];
}

/**
 * Email 27's guard: this version is the newest and has its letter; the plan is still in Awaiting payment, unpaid, with no proof and no recorded part; and the first letter went (before
 * that, the activation letter is drawn from the changed plan, so no "updated" letter goes).
 */
export const updatedLetterGuard = (id: string, version: number): MailGuard => ({
  sql: `EXISTS (SELECT 1 FROM plan_versions v WHERE v.submission_id = ? AND v.version = ? AND v.letter_key IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM plan_versions v WHERE v.submission_id = ? AND v.version > ?)
    AND EXISTS (SELECT 1 FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ? AND s.flow_version = 2 AND s.status = 'awaiting_payment'
      AND p.funds_received_at IS NULL AND p.paid_in_full_card = 0 AND p.paid_in_full_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM plan_payments pp WHERE pp.submission_id = ? AND pp.rejected_at IS NULL)
    AND EXISTS (SELECT 1 FROM scheduled_sends ss WHERE ss.key = 'activation:letter:' || ? AND ss.completed_at IS NOT NULL)`,
  binds: [id, version, id, version, id, id, id],
});

/** Issue #590: the number of windows of a program ("one_window" is 1, "two_window" is 2). */
const windowCount = (program: string) => program === "two_window" ? 2 : 1;
/** Issue #590: this version moved the player to a program with more windows than the version before it. */
async function movedUp(database: D1Database, submissionId: string, version: number): Promise<boolean> {
  const { results } = await database.prepare("SELECT version, values_json FROM plan_versions WHERE submission_id = ? AND version IN (?, ?)").bind(submissionId, version - 1, version).all<{ version: number; values_json: string }>()
    .catch(() => ({ results: [] as { version: number; values_json: string }[] }));
  try {
    const program = (n: number) => (JSON.parse(results.find(row => row.version === n)?.values_json ?? "") as VersionValues).package;
    return windowCount(program(version)) > windowCount(program(version - 1));
  } catch { return false; }
}

/**
 * Email 27 for one plan version: the player first, then the payer and the linked parent (one copy per address), each once (`mail:27:<submission>:v<n>:<recipient hash>`), with the
 * version's letter PDF (issue #590: the player gets x-package-upgraded instead when the version moved them to a higher program). Answers how many were claimed. Never throws. A version replaced by a newer one, or a plan paid or with a proof before the send, sends nothing.
 */
export async function updatedLetterMails(deps: FlowDeps, submissionId: string, version: number, letter: { bytes: Uint8Array; snapshot: Pick<LetterSnapshot, "deadlineAt" | "zone" | "heldUntil"> }): Promise<number> {
  try {
    const plan = await loadPlan(deps.database, submissionId);
    if (!plan) return 0;
    const at = iso((deps.now ?? Date.now)()), values = summary(valuesOfPlan(plan)), heldUntilOn = offerDeadlineDay(letter.snapshot);
    // Issue #449: a change from paying in full to a split shows the old and the new total (from the stored versions, in the agreed currency).
    const totals = await fullToSplitChange(deps.database, plan, version);
    const attachment = { filename: letterFileName(plan.answers_json, version), content: pdfBase64(letter.bytes) };
    // Issue #590 (D1): a move to a higher program before payment sends the player x-package-upgraded with this letter instead of email 27; the payer and the parent keep 27. A full to split
    // change keeps 27 for the player too, because only 27 shows the old and the new total (issue #449).
    const upgraded = !totals && await movedUp(deps.database, submissionId, version);
    return await sendOnce(deps.database, {
      email: "27", event: `${submissionId}:v${version}`, targets: await offerTargets(deps.database, plan), at, guard: updatedLetterGuard(submissionId, version),
      deliver: target => sendLogged(deps, submissionId, target.audience, {
        ...(upgraded && target.audience === "player"
          ? packageUpgradedMail({ to: target.to, playerName: nameOf(plan), program: values.program, windows: values.windows, price: values.investment, full: plan.payment_option === "full", heldUntilOn, baseUrl: deps.baseUrl })
          : updatedLetterMail({ to: target.to, playerName: nameOf(plan), copy: target.audience !== "player", program: values.program, payment: values.payment, investment: values.investment, heldUntilOn, baseUrl: deps.baseUrl, totals })),
        attachments: [attachment], ...letterSender(deps),
      }, target.audience === "player" ? "updated_letter" : "updated_letter_copy"),
    });
  } catch { log("updated_letter_mail_failed"); return 0; }
}

/**
 * POST /api/approvals/[id]/plan-change `{ planVersion?, priceRowId, paymentOption, customAmount?, splitFirst?, splitSecond?, instalments? }`. Answers the updated review with the
 * version, whether its letter PDF is stored and whether email 27 is on its way. `planVersion` is the version the form was opened on (409 when a newer one exists). The same values
 * again, while the newest version has no stored letter, make that version's letter and send email 27 (`retried: true`).
 */
export async function changePlan(request: Request, deps: FlowDeps, user: Staff | null, id: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || user.mustChangePassword) return json({ error: "Sign in required." }, 401);
    if (!can(user, "plans.change")) return json({ error: PLAN_CHANGE_NOT_OWNER }, 403);
    if (!ID.test(id)) return json({ error: "Registration not found." }, 404);
    const database = deps.database, plan = await loadPlan(database, id);
    if (!plan) return json({ error: "Registration not found." }, 404);
    if (!can(user, "registrations.all") && plan.submitted_by_user_id !== user.id) return json({ error: PLAN_CHANGE_NOT_OWNER }, 403);
    const open = await database.prepare("SELECT COUNT(*) AS n FROM plan_payments WHERE submission_id = ? AND rejected_at IS NULL").bind(id).first<{ n: number }>();
    if (plan.status !== "awaiting_payment" || (open?.n ?? 0) > 0 || plan.funds_received_at || plan.paid_in_full_card === 1 || plan.paid_in_full_at) { log("plan_change_refused_state"); return json({ error: PLAN_CHANGE_CLOSED }, 409); }
    // The form sends the plan version it was opened on (`planVersion`); a newer version since then answers 409, so a change never replaces one its sender has not seen.
    let body = await request.json().catch(() => null) as unknown, seen: number | undefined;
    if (body && typeof body === "object" && !Array.isArray(body) && "planVersion" in body) {
      const { planVersion, ...rest } = body as Record<string, unknown>;
      if (typeof planVersion !== "number" || !Number.isInteger(planVersion) || planVersion < 1) return json({ error: "Check the form and try again." }, 400);
      seen = planVersion; body = rest;
    }
    const latest = await database.prepare("SELECT version, letter_key FROM plan_versions WHERE submission_id = ? ORDER BY version DESC LIMIT 1").bind(id).first<{ version: number; letter_key: string | null }>();
    if (seen !== undefined && seen !== (latest?.version ?? 1)) { log("plan_change_refused_stale"); return json({ error: PLAN_CHANGE_STALE }, 409); }
    const nowMs = (deps.now ?? Date.now)(), today = todayIn(deps.zone, nowMs);
    const hasPathway = !!plan.pw_window1;
    const result = validatePlanChange(body, today, await bookFor(database, user), { package: plan.package, letterVersion: plan.pw_letter_version, hasPathway });
    if (!result.ok) return json({ error: Object.values(result.errors)[0] ?? "Check the form and try again.", fields: result.errors }, 400);
    const change = result.change;
    const windows = changedWindows(plan, change);
    const before = valuesOfPlan(plan), after = valuesOfChange(change, windows);
    // The same change again while the newest version has no stored letter (its PDF failed): draw and store that version's letter now, then email 27 under the same rules.
    if (sameValues(before, after) && latest && latest.version > 1 && !latest.letter_key) return await retryLetter(deps, user, id, latest.version, nowMs);
    if (change.custom && !(await canWithSettings(database, user, "funds.review"))) return json({ error: PLAN_CHANGE_CUSTOM, fields: { priceRowId: PLAN_CHANGE_CUSTOM } }, 403);
    if (sameValues(before, after)) return json({ error: PLAN_CHANGE_SAME }, 400);
    // Issue #363 (R2 §5.2): paying in full to a split, before any payment, waits for the funds approver (who sees the old and the new total). Issue #506 (decision 4): so does any
    // change that makes or edits a Custom plan (a dated schedule), whoever asks. The approver's own change applies now.
    if (((before.paymentOption === "full" && after.paymentOption === "split") || !!change.schedule) && !(await canWithSettings(database, user, "funds.approve")))
      return await askApproval(deps, user, plan, { change, windows, before, after, fromVersion: latest?.version ?? 1 }, nowMs);
    const saved = await applyChange(deps, plan, { change, windows, before, after, latestVersion: latest?.version ?? 1 }, { actor: user.id, by: can(user, "registrations.all") ? "admin" : "closer" }, nowMs);
    if (!saved.done) return json({ error: PLAN_CHANGE_STALE }, 409);
    return json({ ok: true, version: saved.version, letterStored: saved.letterStored, ...(await reviewAnswer(deps, user, id)) });
  } catch { log("plan_change_failed"); return json({ error: "The change could not be saved. Try again." }, 500); }
}

type Proposed = { change: PlanChange; windows: string; before: VersionValues; after: VersionValues };
/** The windows line after a change: a new program names its windows again. Issue #789: an approval works it out again, so a change asked before the release names no second window date. */
const changedWindows = (plan: PlanRow, change: PlanChange) => (change.package === plan.package || !plan.pw_window1 ? plan.windows : windowsText(change.package, plan.pw_window1));

/**
 * Saves one change as the next plan version in one guarded batch, then draws its letter and sends email 27. The `plan_changed` event is the claim: Awaiting payment, unchanged since
 * read (submission version), unpaid, no proof or recorded part, and no newer version taken (plus `approval`: that approval still open). Issue #363: the earlier versions are voided
 * in the same batch, and an open full-to-split approval asked on an older version is replaced.
 */
async function applyChange(deps: FlowDeps, plan: PlanRow, proposed: Proposed & { latestVersion: number }, who: { actor: string; by: string; approval?: { id: string; requestedBy: string } }, nowMs: number) {
  const database = deps.database, id = plan.submission_id, at = iso(nowMs), { change, windows, before, after } = proposed;
  // The locked rates stay; the fixed prices follow the new row and amounts (a custom price takes the live lock), as at setup.
  let fxRates = plan.fx_rates_json;
  if (fxRates) {
    try {
      const lock = JSON.parse(fxRates) as LockedRates;
      if (lock && typeof lock === "object" && lock.perEur) fxRates = JSON.stringify(await lockWithFixedPrices(database, lock, { price_row_id: change.priceRow.id, price_override: change.custom ? 1 : 0, bt_price_minor: change.price.btMinor,
        standard_price_minor: change.price.standardMinor, saving_minor: change.price.savingMinor, split_first_minor: change.split?.firstMinor ?? null, split_second_minor: change.split?.secondMinor ?? null }));
    } catch { log("plan_change_lock_unreadable"); }
  }
  const version = Math.max(proposed.latestVersion, 1) + 1;
  const eventId = (deps.newId ?? (() => crypto.randomUUID()))(), claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
  const detail = { version, by: who.by, from: summary(before), to: summary(after), ...(who.approval ? { approvalId: who.approval.id, requestedBy: who.approval.requestedBy } : {}) };
  // Issue #908: a Custom plan's own date, as at registration. A date the payer picked stays; one left from an earlier Custom plan does not.
  const dueDate = change.schedule ? change.schedule[1]?.dueOn ?? null : plan.schedule_json ? null : plan.split_due_date;
  // Issue #506: a change is approved as it is saved only when its actor may approve it: a funds reviewer for a custom price or amounts, the funds approver for a Custom plan.
  // `changePlan` already sends a Custom plan from anyone else to the approver (`askApproval`); this keeps any other caller from saving one as approved.
  const approvedNow = change.custom && (!change.schedule || await isFundsApprover(database, who.actor));
  const approvalOpen = who.approval ? " AND EXISTS (SELECT 1 FROM plan_change_approvals WHERE id = ? AND status = 'open')" : "";
  let done = false;
  try {
    const results = await database.batch([
      // The claim: Awaiting payment, unchanged since read (submission version), unpaid, no proof or recorded part, and no newer version taken.
      database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'plan_changed',?,?
        WHERE EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'awaiting_payment' AND flow_version = 2 AND version = ?)
        AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND funds_received_at IS NULL AND paid_in_full_card = 0 AND paid_in_full_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND rejected_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM plan_versions WHERE submission_id = ? AND version >= ?)${approvalOpen}`)
        .bind(eventId, id, at, who.actor, JSON.stringify(detail), id, plan.version, id, id, id, version, ...(who.approval ? [who.approval.id] : [])),
      // Version 1, once: the plan before its first change, with the letter already stored (kept, no longer current).
      database.prepare(`INSERT INTO plan_versions(submission_id, version, values_json, letter_key, letter_hash, changed_by, changed_at)
        SELECT ?, 1, ?, (SELECT object_key FROM letter_files WHERE submission_id = ?), (SELECT values_hash FROM letter_files WHERE submission_id = ?), ?, ?
        WHERE ${claimed} AND NOT EXISTS (SELECT 1 FROM plan_versions WHERE submission_id = ? AND version = 1)`)
        .bind(id, JSON.stringify(before), id, id, plan.submitted_by_user_id ?? "setup", plan.activated_at ?? plan.letter_sent_at ?? at, eventId, id),
      database.prepare(`INSERT INTO plan_versions(submission_id, version, values_json, letter_key, letter_hash, changed_by, changed_at) SELECT ?, ?, ?, NULL, NULL, ?, ? WHERE ${claimed}`)
        .bind(id, version, JSON.stringify(after), who.actor, at, eventId),
      database.prepare(`UPDATE payment_plans SET package = ?, windows = ?, payment_option = ?, bt_price_minor = ?, standard_price_minor = ?, saving_minor = ?, split_first_minor = ?, split_second_minor = ?,
          split_custom = ?, price_row_id = ?, price_list_name = ?, price_override = ?, schedule_json = ?, next_due_minor = ?, split_due_date = ?, split_approved_at = ?, split_approved_by = ?, split_declined_at = NULL,
          split_decline_reason = NULL, fx_rates_json = ?, updated_at = ? WHERE submission_id = ? AND ${claimed}`)
        .bind(change.package, windows, change.paymentOption, change.price.btMinor, change.price.standardMinor, change.price.savingMinor, change.split?.firstMinor ?? null, change.split?.secondMinor ?? null,
          change.custom ? 1 : 0, change.priceRow.id, change.priceRow.listName, change.custom ? 1 : 0, change.schedule ? JSON.stringify(change.schedule) : null, change.schedule?.[1]?.amountMinor ?? null, dueDate,
          approvedNow ? at : null, approvedNow ? who.actor : null, fxRates, at, id, eventId),
      // Issue #908: the change writes a new letter, so the plan takes the rule of a new registration (`planStatements`): 6 weeks, no date picker.
      database.prepare(`INSERT INTO payment_plan_extras(submission_id, second_due_after_video, second_due_six_weeks) SELECT ?, 1, 1 WHERE ${claimed}
        ON CONFLICT(submission_id) DO UPDATE SET second_due_after_video = 1, second_due_six_weeks = 1, second_due_pick_required = 0`).bind(id, eventId),
      database.prepare(`UPDATE plan_pathway SET one_window_minor = ?, two_window_minor = ?, updated_at = ? WHERE submission_id = ? AND ${claimed}`).bind(change.listPrices.oneMinor, change.listPrices.twoMinor, at, id, eventId),
      // A new version, so the scheduled reminders decide again on the new amounts.
      database.prepare(`UPDATE onboarding_submissions SET version = version + 1, updated_at = ? WHERE id = ? AND ${claimed}`).bind(at, id, eventId),
      // Issue #359: the player's open "Request a change to my plan" closes with the change (the player can ask again).
      database.prepare(`UPDATE payment_tasks SET status = 'done', outcome = 'plan_changed', reason = ?, done_by = ?, done_at = ? WHERE submission_id = ? AND kind = 'plan_change_request' AND status = 'open' AND ${claimed}`)
        .bind(`Plan changed (version ${version}).`, who.actor, at, id, eventId),
      // Issue #363: this approval is approved; any other open one was asked on the plan before this change, so it is replaced.
      ...(who.approval ? [database.prepare(`UPDATE plan_change_approvals SET status = 'approved', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'open' AND ${claimed}`).bind(who.actor, at, who.approval.id, eventId)] : []),
      database.prepare(`UPDATE plan_change_approvals SET status = 'replaced', decided_at = ? WHERE submission_id = ? AND status = 'open' AND ${claimed}`).bind(at, id, eventId),
      ...voidStatements(database, { id, version, at, actor: who.actor }, eventId),
    ]);
    done = results[0].meta.changes === 1 && results[3].meta.changes === 1;
  } catch { log("plan_change_database_failed"); }
  if (!done) return { done: false as const, version, letterStored: false };
  const changed = (await loadPlan(database, id))!;
  // The letter of this version, under its own key; only then email 27 (sent in the background, once per version and recipient).
  const letter = await versionLetter(deps, changed, version, nowMs).catch(() => { log("plan_change_letter_failed"); return null; });
  if (letter) {
    const work = updatedLetterMails(deps, id, version, letter);
    if (deps.defer) deps.defer(work); else await work;
  }
  return { done: true as const, version, letterStored: !!letter };
}

export const PLAN_CHANGE_APPROVAL_OPEN = "A change to a split is already waiting for the funds approver. Wait for the decision, or ask them to decline it first.";
/** Issue #506: whether a stored approval makes a Custom plan (its change has a dated schedule). */
const customOf = (row: { change_json: string }) => { try { return !!(JSON.parse(row.change_json) as { change?: { schedule?: unknown } }).change?.schedule; } catch { return false; } };
export const PLAN_CHANGE_APPROVAL_GONE = "This change is no longer waiting for a decision. Reload the page.";

/** Issue #363: the open full-to-split approval of a plan, as the Change plan card shows it: the old total next to the new one, who asked and when. */
export type PlanChangeApprovalView = { id: string; from: { program: string; payment: string; investment: string }; to: { program: string; payment: string; investment: string };
  fromTotal: string; toTotal: string; requestedBy: string; requestedAt: string; /** Issue #506: the change makes or edits a Custom plan. */ custom?: boolean };
type ApprovalRow = { id: string; submission_id: string; from_version: number; change_json: string; from_total_minor: number; to_total_minor: number; requested_by: string; requested_at: string; status: string; who?: string | null };

export async function openPlanChangeApproval(database: D1Database, submissionId: string): Promise<PlanChangeApprovalView | null> {
  const row = await database.prepare(`SELECT p.*, COALESCE(a.name, a.email, p.requested_by) AS who FROM plan_change_approvals p LEFT JOIN account a ON a.id = p.requested_by
    WHERE p.submission_id = ? AND p.status = 'open'`).bind(submissionId).first<ApprovalRow>().catch(() => null);
  if (!row) return null;
  try {
    const stored = JSON.parse(row.change_json) as Proposed;
    const from = summary(stored.before), to = summary(stored.after);
    return { id: row.id, custom: customOf(row), from: { program: from.program, payment: from.payment, investment: from.investment }, to: { program: to.program, payment: to.payment, investment: to.investment },
      fromTotal: euro(row.from_total_minor), toTotal: euro(row.to_total_minor), requestedBy: row.who ?? row.requested_by, requestedAt: row.requested_at };
  } catch { log("plan_change_approval_unreadable"); return null; }
}

/**
 * Issue #363 (R2 §5.2): a closer (or an admin who is not the funds approver) moves a plan from paying in full to a split. Nothing on the plan changes: the change waits as an
 * approval (one open per plan) that shows the old and the new total, the event is logged, and each funds approver gets a notification. No letter or email 27 goes until approval.
 */
async function askApproval(deps: FlowDeps, user: Staff, plan: PlanRow, proposed: Proposed & { fromVersion: number }, nowMs: number): Promise<Response> {
  const database = deps.database, id = plan.submission_id, at = iso(nowMs), approvalId = (deps.newId ?? (() => crypto.randomUUID()))();
  const fromTotal = planTotalMinor(proposed.before), toTotal = planTotalMinor(proposed.after), name = nameOf(plan) || "A player";
  const { results: approvers } = await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1 AND is_funds_approver = 1").all<{ id: string }>();
  const inserted = "EXISTS (SELECT 1 FROM plan_change_approvals WHERE id = ? AND requested_at = ?)";
  const custom = !!proposed.change.schedule, what = custom ? "a Custom plan" : "a split";
  const detailText = `${custom ? "Change to a Custom plan" : "Full to split"} asked: total ${euro(fromTotal)} now, ${euro(toTotal)} after. Waiting for the funds approver.`;
  try {
    await database.batch([
      database.prepare(`INSERT INTO plan_change_approvals(id, submission_id, from_version, change_json, from_total_minor, to_total_minor, requested_by, requested_at, status) VALUES (?,?,?,?,?,?,?,?,'open')
        ON CONFLICT(submission_id) WHERE status = 'open' DO NOTHING`)
        .bind(approvalId, id, proposed.fromVersion, JSON.stringify({ change: proposed.change, windows: proposed.windows, before: proposed.before, after: proposed.after }), fromTotal, toTotal, user.id, at),
      database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'plan_change_approval_requested',?,? WHERE ${inserted}`)
        .bind(crypto.randomUUID(), id, at, user.id, JSON.stringify({ approvalId, fromVersion: proposed.fromVersion, from: summary(proposed.before), to: summary(proposed.after), summary: detailText }), approvalId, at),
      ...approvers.map(approver => database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) SELECT ?, ?, 'plan_change_approval', ?, ?, ?, ? WHERE ${inserted}`)
        .bind(crypto.randomUUID(), approver.id, `${name}: approve a change to ${what}`, `Total ${euro(fromTotal)} now, ${euro(toTotal)} after the change. Approve or decline it on the registration.`, `/approvals/${id}`, at, approvalId, at)),
    ]);
  } catch { log("plan_change_approval_failed"); return json({ error: "The change could not be saved. Try again." }, 500); }
  const saved = await database.prepare("SELECT id FROM plan_change_approvals WHERE id = ?").bind(approvalId).first<{ id: string }>();
  if (!saved) return json({ error: PLAN_CHANGE_APPROVAL_OPEN }, 409);
  log("plan_change_approval_requested");
  return json({ ok: true, pending: true, ...(await reviewAnswer(deps, user, id)) });
}

/**
 * POST /api/approvals/[id]/plan-change/approval `{ approvalId, decision: "approve" | "decline", reason? }` (issue #363): the funds approver decides a full-to-split change.
 * Approve saves it as the next plan version (the same guarded batch as Change plan, so the plan must still be unpaid with no proof and on the version it was asked on), then its
 * letter and email 27. A plan that changed or was paid since makes the approval `replaced` (409). Decline keeps the plan, records the reason and tells the person who asked.
 */
export async function decidePlanChangeApproval(request: Request, deps: FlowDeps, user: Staff | null, id: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || user.mustChangePassword) return json({ error: "Sign in required." }, 401);
    if (!(await canWithSettings(deps.database, user, "funds.approve"))) return json({ error: APPROVER_ONLY }, 403);
    if (!ID.test(id)) return json({ error: "Registration not found." }, 404);
    const body = await request.json().catch(() => null) as { approvalId?: unknown; decision?: unknown; reason?: unknown } | null;
    if (!body || typeof body.approvalId !== "string" || !ID.test(body.approvalId) || (body.decision !== "approve" && body.decision !== "decline")) return json({ error: "Check the form and try again." }, 400);
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (body.decision === "decline" && (!reason || reason.length > 1000)) return json({ error: "Give the reason for the decline. The closer reads it.", fields: { reason: "Give the reason for the decline." } }, 400);
    const database = deps.database, nowMs = (deps.now ?? Date.now)(), at = iso(nowMs);
    const row = await database.prepare("SELECT * FROM plan_change_approvals WHERE id = ? AND submission_id = ?").bind(body.approvalId, id).first<ApprovalRow>();
    if (!row || row.status !== "open") return json({ error: PLAN_CHANGE_APPROVAL_GONE }, 409);
    const plan = await loadPlan(database, id);
    if (!plan) return json({ error: "Registration not found." }, 404);
    const name = nameOf(plan) || "The player";
    if (body.decision === "decline") {
      const eventId = crypto.randomUUID(), claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
      const results = await database.batch([
        database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'plan_change_approval_declined',?,? WHERE EXISTS (SELECT 1 FROM plan_change_approvals WHERE id = ? AND status = 'open')`)
          .bind(eventId, id, at, user.id, JSON.stringify({ approvalId: row.id, reason, summary: `${customOf(row) ? "Change to a Custom plan" : "Full to split"} declined: ${reason}` }), row.id),
        database.prepare(`UPDATE plan_change_approvals SET status = 'declined', decided_by = ?, decided_at = ?, decline_reason = ? WHERE id = ? AND status = 'open' AND ${claimed}`).bind(user.id, at, reason, row.id, eventId),
        database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) SELECT ?, ?, 'plan_change_declined', ?, ?, ?, ? WHERE ${claimed}`)
          .bind(crypto.randomUUID(), row.requested_by, `${name}: the change to ${customOf(row) ? "a Custom plan" : "a split"} was declined`, `The plan stays as it was. Reason: ${reason}`, `/approvals/${id}`, at, eventId),
      ]);
      if (results[0].meta.changes !== 1) return json({ error: PLAN_CHANGE_APPROVAL_GONE }, 409);
      log("plan_change_approval_declined");
      return json({ ok: true, declined: true, ...(await reviewAnswer(deps, user, id)) });
    }
    let stored: Proposed;
    try { stored = JSON.parse(row.change_json) as Proposed; } catch { return json({ error: PLAN_CHANGE_APPROVAL_GONE }, 409); }
    const open = await database.prepare("SELECT COUNT(*) AS n FROM plan_payments WHERE submission_id = ? AND rejected_at IS NULL").bind(id).first<{ n: number }>();
    const latest = await database.prepare("SELECT version FROM plan_versions WHERE submission_id = ? ORDER BY version DESC LIMIT 1").bind(id).first<{ version: number }>();
    const closed = plan.status !== "awaiting_payment" || (open?.n ?? 0) > 0 || !!plan.funds_received_at || plan.paid_in_full_card === 1 || !!plan.paid_in_full_at;
    if (closed || (latest?.version ?? 1) !== row.from_version) {
      await database.prepare("UPDATE plan_change_approvals SET status = 'replaced', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'open'").bind(user.id, at, row.id).run();
      log("plan_change_approval_replaced");
      return json({ error: closed ? PLAN_CHANGE_CLOSED : PLAN_CHANGE_STALE }, 409);
    }
    const windows = changedWindows(plan, stored.change), after = { ...stored.after, windows };
    const saved = await applyChange(deps, plan, { ...stored, windows, after, latestVersion: latest?.version ?? 1 }, { actor: user.id, by: "approver", approval: { id: row.id, requestedBy: row.requested_by } }, nowMs);
    if (!saved.done) return json({ error: PLAN_CHANGE_STALE }, 409);
    log("plan_change_approval_approved");
    return json({ ok: true, version: saved.version, letterStored: saved.letterStored, ...(await reviewAnswer(deps, user, id)) });
  } catch { log("plan_change_approval_decide_failed"); return json({ error: "The decision could not be saved. Try again." }, 500); }
}

/** The updated review and the version list, as the card shows them after a save. */
async function reviewAnswer(deps: FlowDeps, user: Staff, id: string) {
  const review = await staffReview(deps, user, id);
  return { review, versions: await planVersions(deps.database, id), approval: await openPlanChangeApproval(deps.database, id) };
}

/**
 * QA of PR #342: the letter of the newest version failed (drawn or stored), so the plan has the new values but no letter or email 27 went. The caller already checked the sender
 * (closer on their own plan, or an admin) and the state (Awaiting payment, no proof, nothing paid). This draws and stores that version's letter, then sends email 27 under the same
 * once-per-version rules (its guard needs the stored letter). Nothing else changes and no new version is made.
 */
async function retryLetter(deps: FlowDeps, user: Staff, id: string, version: number, nowMs: number): Promise<Response> {
  const plan = await loadPlan(deps.database, id);
  if (!plan) return json({ error: "Registration not found." }, 404);
  const letter = await versionLetter(deps, plan, version, nowMs).catch(() => { log("plan_change_letter_failed"); return null; });
  log(letter ? "plan_change_letter_retried" : "plan_change_letter_retry_failed");
  if (letter) {
    const work = updatedLetterMails(deps, id, version, letter);
    if (deps.defer) deps.defer(work); else await work;
  }
  return json({ ok: true, version, retried: true, letterStored: !!letter, ...(await reviewAnswer(deps, user, id)) });
}

export const ADJUST_TOO_BIG = (tolerance: string, agreed: string) =>
  `The amount due can move at most ${tolerance} from the agreed ${agreed} in total, however many adjustments are made. Use Change plan with a custom amount, which needs a funds reviewer's approval.`;
export const ADJUST_SAME = "Enter an amount different from the amount due now.";

/**
 * Issue #344 (PRD section 7, "Adjust amount due"): before payment, the funds approver changes the amount due now by up to the tolerance (either way), with a reason. The payment
 * screen and the letter follow: the same guarded batch as Change plan (a new plan version, the plan updated, the submission version bumped), then the version's letter and email 27
 * (#342). QA F1: in total the amount due stays within the tolerance of the agreed amount (`agreedFirstDue`), however many adjustments are made. The first payment and the total move by the difference (a split's first amount or a Custom plan's first instalment, and the price); the offer deadline, the reference
 * and the later instalments stay. A bigger change keeps using Change plan with a custom amount (approval). POST /api/approvals/[id]/adjust-due `{ amount, reason, planVersion? }`.
 */
export async function adjustAmountDue(request: Request, deps: FlowDeps, user: Staff | null, id: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || user.mustChangePassword) return json({ error: "Sign in required." }, 401);
    if (!(await canWithSettings(deps.database, user, "funds.approve"))) return json({ error: APPROVER_ONLY }, 403);
    if (!ID.test(id)) return json({ error: "Registration not found." }, 404);
    const database = deps.database, plan = await loadPlan(database, id);
    if (!plan) return json({ error: "Registration not found." }, 404);
    const open = await database.prepare("SELECT COUNT(*) AS n FROM plan_payments WHERE submission_id = ? AND rejected_at IS NULL").bind(id).first<{ n: number }>();
    if (plan.status !== "awaiting_payment" || (open?.n ?? 0) > 0 || plan.funds_received_at || plan.paid_in_full_card === 1 || plan.paid_in_full_at) return json({ error: PLAN_CHANGE_CLOSED }, 409);
    const body = await request.json().catch(() => null) as { amount?: unknown; reason?: unknown; planVersion?: unknown } | null;
    if (!body || typeof body !== "object") return json({ error: "Check the form and try again." }, 400);
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!reason || reason.length > 1000) return json({ error: "Give the reason for the change.", fields: { reason: "Give the reason for the change." } }, 400);
    if (typeof body.amount !== "string" || !amountOk(body.amount)) return json({ error: "Enter the new amount due in euros.", fields: { amount: "Enter the new amount due in euros." } }, 400);
    const [whole, fraction = ""] = normalizeAmount(body.amount).split("."), newDue = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
    const latest = await database.prepare("SELECT version FROM plan_versions WHERE submission_id = ? ORDER BY version DESC LIMIT 1").bind(id).first<{ version: number }>();
    if (body.planVersion !== undefined && body.planVersion !== (latest?.version ?? 1)) return json({ error: PLAN_CHANGE_STALE }, 409);
    // QA F1: the limit is cumulative. The new amount is checked against the agreed amount (`agreedFirstDue`), not the amount due now, so repeated adjustments cannot add up past
    // the tolerance (QA F3: the effective tolerance, never more than half the agreed amount). The claim below checks the price this read, so two adjustments at once cannot both pass.
    const due = dueOf(plan, 1), delta = newDue - due, agreed = await agreedFirstDue(database, plan), tolerance = eurTolerance(agreed, await readTolerance(database));
    if (delta === 0) return json({ error: ADJUST_SAME, fields: { amount: ADJUST_SAME } }, 400);
    if (Math.abs(newDue - agreed) > tolerance) return json({ error: ADJUST_TOO_BIG(euro(tolerance), euro(agreed)), fields: { amount: ADJUST_TOO_BIG(euro(tolerance), euro(agreed)) } }, 400);
    const before = valuesOfPlan(plan), schedule = before.schedule ? before.schedule.map((item, index) => index === 0 ? { ...item, amountMinor: item.amountMinor + delta } : item) : null;
    const split = before.paymentOption === "split";
    // The full price follows a Full plan's price when they were the same (Price Book plans); a split keeps its pay-in-full price.
    const after: VersionValues = { ...before, btPriceMinor: before.btPriceMinor + delta, standardPriceMinor: !split && before.standardPriceMinor === before.btPriceMinor ? before.standardPriceMinor + delta : before.standardPriceMinor,
      splitFirstMinor: split && before.splitFirstMinor !== null ? before.splitFirstMinor + delta : before.splitFirstMinor, schedule };
    if (after.btPriceMinor <= 0 || (split && (after.splitFirstMinor ?? 0) <= 0)) return json({ error: "Enter the new amount due in euros.", fields: { amount: "Enter the new amount due in euros." } }, 400);
    const nowMs = (deps.now ?? Date.now)(), at = iso(nowMs);
    let fxRates = plan.fx_rates_json;
    if (fxRates) {
      try {
        const lock = JSON.parse(fxRates) as LockedRates;
        if (lock && typeof lock === "object" && lock.perEur) fxRates = JSON.stringify(await lockWithFixedPrices(database, lock, { price_row_id: plan.price_row_id, price_override: plan.price_override, bt_price_minor: after.btPriceMinor,
          standard_price_minor: after.standardPriceMinor, saving_minor: after.savingMinor, split_first_minor: after.splitFirstMinor, split_second_minor: after.splitSecondMinor }));
      } catch { log("adjust_due_lock_unreadable"); }
    }
    const version = Math.max(latest?.version ?? 1, 1) + 1;
    const eventId = (deps.newId ?? (() => crypto.randomUUID()))(), claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
    const detail = { version, from: euro(due), to: euro(newDue), change: signedEuro(delta), agreed: euro(agreed), toleranceMinor: tolerance, reason };
    let done = false;
    try {
      const results = await database.batch([
        database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'amount_due_adjusted',?,?
          WHERE EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'awaiting_payment' AND flow_version = 2 AND version = ?)
          AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND funds_received_at IS NULL AND paid_in_full_card = 0 AND paid_in_full_at IS NULL AND bt_price_minor = ?)
          AND NOT EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = ? AND rejected_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM plan_versions WHERE submission_id = ? AND version >= ?)`)
          .bind(eventId, id, at, user.id, JSON.stringify(detail), id, plan.version, id, plan.bt_price_minor, id, id, version),
        database.prepare(`INSERT INTO plan_versions(submission_id, version, values_json, letter_key, letter_hash, changed_by, changed_at)
          SELECT ?, 1, ?, (SELECT object_key FROM letter_files WHERE submission_id = ?), (SELECT values_hash FROM letter_files WHERE submission_id = ?), ?, ?
          WHERE ${claimed} AND NOT EXISTS (SELECT 1 FROM plan_versions WHERE submission_id = ? AND version = 1)`)
          .bind(id, JSON.stringify(before), id, id, plan.submitted_by_user_id ?? "setup", plan.activated_at ?? plan.letter_sent_at ?? at, eventId, id),
        database.prepare(`INSERT INTO plan_versions(submission_id, version, values_json, letter_key, letter_hash, changed_by, changed_at) SELECT ?, ?, ?, NULL, NULL, ?, ? WHERE ${claimed}`)
          .bind(id, version, JSON.stringify(after), user.id, at, eventId),
        database.prepare(`UPDATE payment_plans SET bt_price_minor = ?, standard_price_minor = ?, split_first_minor = ?, schedule_json = ?, fx_rates_json = ?, updated_at = ? WHERE submission_id = ? AND ${claimed}`)
          .bind(after.btPriceMinor, after.standardPriceMinor, after.splitFirstMinor, schedule ? JSON.stringify(schedule) : plan.schedule_json, fxRates, at, id, eventId),
        database.prepare(`UPDATE onboarding_submissions SET version = version + 1, updated_at = ? WHERE id = ? AND ${claimed}`).bind(at, id, eventId),
        // Issue #363: the earlier letters are voided, and an open full-to-split approval asked on the plan before this is replaced.
        database.prepare(`UPDATE plan_change_approvals SET status = 'replaced', decided_at = ? WHERE submission_id = ? AND status = 'open' AND ${claimed}`).bind(at, id, eventId),
        ...voidStatements(database, { id, version, at, actor: user.id }, eventId),
      ]);
      done = results[0].meta.changes === 1 && results[3].meta.changes === 1;
    } catch { log("adjust_due_database_failed"); }
    if (!done) return json({ error: PLAN_CHANGE_STALE }, 409);
    const changed = (await loadPlan(database, id))!;
    const letter = await versionLetter(deps, changed, version, nowMs).catch(() => { log("adjust_due_letter_failed"); return null; });
    if (letter) {
      const work = updatedLetterMails(deps, id, version, letter);
      if (deps.defer) deps.defer(work); else await work;
    }
    return json({ ok: true, version, letterStored: !!letter, ...(await reviewAnswer(deps, user, id)) });
  } catch { log("adjust_due_failed"); return json({ error: "The change could not be saved. Try again." }, 500); }
}
