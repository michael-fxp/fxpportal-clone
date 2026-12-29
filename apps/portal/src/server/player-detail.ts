import { activityFrom, nextActionFor, paymentStatusLabel, toPlayerView } from "@/lib/player-detail";
import { filmingGuideForContact } from "./filming-guide";
import type { ActivityEvent, ActivityInput, PlayerDetail } from "@/lib/player-detail";
import { playerWithdrawals } from "./withdrawals";
import { byNewest } from "@/lib/activity-log";
import type { LogEntry } from "@/lib/activity-log";
import { playerActivity } from "./activity-log";
import { summarize } from "@/lib/payments";
import type { ApprovalStatus, RegistrationStatus } from "@/lib/player-approvals";
import { intakeSections } from "@/lib/intake-fields";
import { matchFieldDefs, withListedPositions } from "@/lib/players";
import type { GhlContact, GhlField, GhlPlayerDetail } from "@/lib/players";
import { fieldsFor } from "@/lib/prefill-sources";
import { editForm, editSpecs } from "@/lib/player-edit";
import type { EditForm } from "@/lib/player-edit";
import type { GuardianDetails } from "@/lib/guardian";
import { contactAnonymisedSql, contactRegistrationsSql } from "./anonymised-contact";
import { cvSummary } from "./cv";
import { isHeld, waitingForFunds } from "./held-players";
import type { GhlConfig } from "./ghl";
import { playerProfileCopyFirst } from "./ghl-copy";
import type { Defer } from "./ghl-copy";
import { afterResponse } from "./ghl-copy-runtime";
import { readGuardian } from "./guardian";
import { CONTACT_ID, isPortalOnly, portalProfile, resolveOwnContact } from "./own-contact";
import type { OwnAccount, OwnContact } from "./own-contact";
import { paymentLinkState } from "@/lib/payment-link";
import { playerWizardInput, wizardSteps } from "@/lib/player-wizard";
import type { WizardInput, WizardStep } from "@/lib/player-wizard";
import { cvSent } from "@/lib/journey-tracker";
import { cvSectionsDone, readCvAnswers } from "@/lib/cv-answers";
import { cvPrefillFor } from "./cv-prefill";
import { loadLedger } from "./payments-ledger";
import { contactBalance } from "./migrated-access";
import { contactFitRow } from "./migrated-fit";
import { matchGaps, migratedFit } from "@/lib/migrated-fit";
import { contactPlanTier } from "./player-list-extras";
import { levelTier, playerTier } from "@/lib/levels";
import { openingRange, savedLevelRange, withRangeInUse } from "./player-level";
import { newFlowSummary } from "./new-flow-summary";
import { playerTasks } from "./player-tasks";
import { playerChanges } from "./player-edit";
import { playerPartners } from "./partners";
import { staffTooFewClipsAt, tooFewClipsAt } from "./too-few-clips";
import type { PartnerRef } from "@/lib/partners";
import { playerStatus } from "./players-store";
import { doneVideoLink, videoSummary } from "./videos";

export { CONTACT_ID };
export { newFlowSummary };

type SubmissionRow = { id: string; status: ApprovalStatus; submitted_at: string; resubmitted_from: string | null; closer_name: string | null; submitted_by_email: string | null; player_account_id: string | null; has_receipt: number };
// `has_receipt`: the receipt is the only file a registration stores (`files_json`, written by the payment link upload); a fully paid registration can be sent for review without one.
const SUBMISSION_COLUMNS = "s.id, s.status, s.submitted_at, s.resubmitted_from, s.submitted_by_email, s.player_account_id, c.name AS closer_name, json_array_length(COALESCE(s.files_json, '[]')) > 0 AS has_receipt";

/** Issue #727: Anonymise leaves GHL alone, so its CV Link and pre-call CV are taken out of what the page sends about an anonymised player. */
function withoutCvLinks<T extends { player: GhlPlayerDetail; contact: GhlContact; fields: GhlField[] }>(profile: T): T {
  const { player, contact, fields } = profile, links = new Set([...matchFieldDefs(fields).cvUrl, ...fieldsFor(fields, ["intakeCv"]).intakeCv].map(field => field.id));
  return { ...profile, player: { ...player, cvUrl: "", ...(player.assetText ? { assetText: { ...player.assetText, cv: "" } } : {}) },
    contact: { ...contact, customFields: contact.customFields?.filter(entry => !entry.id || !links.has(entry.id)) } };
}

/**
 * One player for the Player Detail page (plan 0068), keyed by GHL contact ID, or undefined when GHL has no such player of the required type.
 * The profile comes from the D1 copy of the GHL contact (plan 0084), with no GHL call; a player with no `player_contacts` row or no copy yet is read from GHL live
 * (two reads: the cached field list and the contact) and nothing is stored (decision 5). `copiedAt` says when the copy was taken (null: read live). D1 gives the player's status (`player.list`; no `player_contacts` row is "not in a list", plan 0083) and the registrations made in the portal for this contact: the ones linked to it
 * (`ghl_contact_id`, set on approval) and the ones not linked yet whose player email is the contact's email, so a registration still waiting for payment or approval shows too.
 * The newest registration is the one the page describes; the activity covers all of them, plus pauses recorded by the portal. Nothing is written anywhere.
 * A player onboarded before the portal has no D1 rows: every D1 part is then empty.
 */
/**
 * Issue #538 (PRD #535, AC 6 and 7): the profile is read copy first (`playerProfileCopyFirst`): a copy older than 15 minutes is answered as it is and refreshed from GHL after
 * the response (`defer`); GHL is read live only with no copy. `activity: false` (the page) leaves out the staff activity feed (`activity` is then empty): the Activity tab and
 * the Recent Activity card fetch it when they open (`playerActivityFeed`, GET /api/players/<id>/activity).
 */
export async function getPlayerDetail(config: GhlConfig, database: D1Database, contactId: string, options: { defer?: Defer; activity?: boolean } = {}): Promise<PlayerDetail | undefined> {
  if (!CONTACT_ID.test(contactId)) return undefined;
  // A contact approved while GHL was read-only was never in GHL: its profile comes from the approved registration, and it cannot be edited or synced.
  const portalOnly = isPortalOnly(contactId), withActivity = options.activity ?? true;
  const found = portalOnly ? await portalProfile(database, contactId) : await playerProfileCopyFirst(config, database, contactId, options.defer ?? afterResponse);
  if (!found) return undefined;
  const email = found.player.email.toLowerCase();
  const { results: submissions } = await database.prepare(`SELECT ${SUBMISSION_COLUMNS}
      FROM onboarding_submissions s LEFT JOIN account c ON c.id = s.submitted_by_user_id
      WHERE ${contactRegistrationsSql("?1", "?2")} ORDER BY s.submitted_at DESC, s.rowid DESC`)
    .bind(contactId, email).all<SubmissionRow>();
  // The player account behind the page: the newest registration linked to one, else the contact's login link.
  const linked = submissions.find(row => row.player_account_id)?.player_account_id
    ?? (await database.prepare("SELECT account_id FROM player_account_contacts WHERE contact_id = ?").bind(contactId).first<{ account_id: string }>())?.account_id;
  const anonymised = !!(await database.prepare(`SELECT 1 WHERE ${contactAnonymisedSql("?1", "?2")}`).bind(contactId, email).first());
  const { player, copiedAt, contact, fields } = anonymised ? withoutCvLinks(found) : found;
  const [{ detail, activityInput, partners }, changes, extra] = await Promise.all([compose(database, player, contactId, submissions, anonymised), withActivity ? playerChanges(database, contactId) : [], withActivity ? playerActivity(database, contactId, submissions.map(row => row.id)) : []]);
  // Issue #819: nor withdrawn footage before the first funds are confirmed.
  if (await waitingForFunds(database, contactId)) activityInput.withdrawals = activityInput.withdrawals?.filter(item => item.kind !== "video");
  // The player progress stepper (staff): the newest registration's status and its latest payment link's state, as the player's own view reads them.
  const newest = submissions[0];
  const link = newest?.status === "awaiting_payment"
    ? await database.prepare("SELECT sent_at, send_error, used_at, revoked_at, expires_at FROM payment_links WHERE submission_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(newest.id)
      .first<{ sent_at: string | null; send_error: string | null; used_at: string | null; revoked_at: string | null; expires_at: string }>()
    : null;
  const registration = newest ? { status: newest.status as RegistrationStatus, linkState: link ? paymentLinkState(link, Date.now()) : null } : null;
  // Issue #501 (QA fix): the GHL balance only for a migrated contact (`migratedContactSql`, the rule the lock uses); a new-flow player's money is their plan's (Payment Status).
  const balance = portalOnly ? null : await contactBalance(database, contactId);
  // Issue #635: the summary's Level is `playerTier`, as the Players list and matching read it: the GHL tier first, then the newest linked plan's.
  const planTier = await contactPlanTier(database, contactId).catch(() => { console.error(JSON.stringify({ event: "player_detail_tier_failed" })); return null; });
  // Issue #844: the range in use has that tier as its upper end (`withRangeInUse`); `levels.range` is what Edit player and the Shortlist card open with (`openingRange`).
  const saved = portalOnly ? null : await savedLevelRange(database, contactId).catch(() => { console.error(JSON.stringify({ event: "player_detail_level_range_failed" })); return null; });
  const set = levelTier(detail.player.level), levels = { set, plan: planTier, range: openingRange(detail.player, planTier, saved) };
  // Issue #822: a video by any route comes before the "No clips yet" mark.
  const video = await videoSummary(database, contactId, { staff: true }), fewClipsAt = linked && !video && !player.videoUrl ? await staffTooFewClipsAt(database, contactId, linked) : null;
  detail.player = { ...withRangeInUse(detail.player, playerTier(levels.set, levels.plan), saved), balance: balance ?? undefined };
  if (!balance) delete detail.player.balance;
  detail.player = withListedPositions(detail.player);
  // Issue #876: `balance` is set for a migrated contact only, so no other player costs the read.
  const own = balance && !anonymised ? await contactFitRow(database, contactId).catch(() => { console.error(JSON.stringify({ event: "player_detail_match_gaps_failed" })); return null; }) : null;
  const gaps = own ? matchGaps(contactId, migratedFit(own, new Date().toISOString().slice(0, 10))) : [];
  return { ...detail, registration, activity: withActivity ? staffActivity(activityFrom({ ...activityInput, uploads: [], changes }), extra) : [], edit: portalOnly ? undefined : editForm(editSpecs(contact, fields), detail.player.list !== null ? partners : undefined, levels.range), copiedAt, ...(portalOnly ? { portalOnly: true } : { levels }), intake: intakeSections(contact, fields, "admin"),
    // The guardian a player saved in Settings (plan 0073). Read only here.
    guardian: linked ? await readGuardian(database, linked) : null, video,
    // Issue #228: the filming guide line on the Assets tab, through the same player account as the guardian.
    filmingGuide: await filmingGuideForContact(database, contactId, linked), ...(fewClipsAt ? { tooFewClipsAt: fewClipsAt } : {}), ...(gaps.length ? { matchGaps: gaps } : {}) };
}

/**
 * Issue #659: what the Edit player modal needs when it opens from the Players table, where the page's `detail` is not at hand: the player's name, the form (null for a portal-only
 * player, which has no GHL contact to save to) and the read-only guardian. The same read as the page (no activity feed), so the two forms cannot differ. Undefined: no such player.
 */
export async function getPlayerEditState(config: GhlConfig, database: D1Database, contactId: string, defer?: Defer): Promise<{ name: string; edit: EditForm | null; guardian: GuardianDetails | null } | undefined> {
  const detail = await getPlayerDetail(config, database, contactId, { activity: false, defer });
  return detail && { name: detail.player.name, edit: detail.edit ?? null, guardian: detail.guardian };
}

/** Issue #538 (AC 7): the staff activity feed alone, for the Activity tab and the Recent Activity card when they open (GET /api/players/<id>/activity). Undefined: no such player. */
export async function playerActivityFeed(config: GhlConfig, database: D1Database, contactId: string, defer?: Defer): Promise<ActivityEvent[] | undefined> {
  return (await getPlayerDetail(config, database, contactId, { defer }))?.activity;
}

/**
 * Issue #275: the staff Activity tab is every source in one list, newest first. `activityFrom` keeps the registrations, decisions, payment links, the old ledger, pauses and
 * record edits; `playerActivity` adds the new payment flow, CV and video changes (the player's uploads among them, so `uploads` is left out above), stages, opportunity
 * requests and the contact log, each with who did it and a link.
 */
function staffActivity(events: readonly ActivityEvent[], extra: readonly LogEntry[]): ActivityEvent[] {
  return [...events, ...extra.map(entry => ({ id: entry.id, at: entry.at, title: entry.title, tone: entry.tone, type: entry.type, actor: entry.actor, ...(entry.href ? { href: entry.href } : {}) }))].sort(byNewest);
}

/**
 * The signed-in player's own record for Home (plan 0073), or why there is none. The account comes from the session; no URL or client value reaches this.
 * D1 rows are only the submissions linked to this account for this contact, so a sibling's registration on a shared contact never shows. `toPlayerView` then takes out every staff-only value on the server.
 * The CV form's address (plan 0075) is added after that, and only in `form_sent`, so a reload shows the form again and admins never get it.
 */
export async function getOwnPlayerDetail(config: GhlConfig, database: D1Database, account: OwnAccount, resolved?: OwnContact): Promise<{ status: "ready"; detail: PlayerDetail } | { status: "not_linked" | "not_ready" | "mismatch" }> {
  // `resolved`: the contact already resolved in this request (the player pages share one with the sidebar's steps).
  const own = resolved ?? await resolveOwnContact(config, database, account);
  if (own.status !== "ready") return own;
  const { results: submissions } = await database.prepare(`SELECT ${SUBMISSION_COLUMNS}
      FROM onboarding_submissions s LEFT JOIN account c ON c.id = s.submitted_by_user_id
      WHERE s.player_account_id = ? AND s.ghl_contact_id = ? ORDER BY s.submitted_at DESC, s.rowid DESC`)
    .bind(account.id, own.contactId).all<SubmissionRow>();
  const { detail, activityInput } = await compose(database, own.player, own.contactId, submissions);
  const [video, fewClipsAt] = await Promise.all([videoSummary(database, own.contactId), tooFewClipsAt(database, account.id)]);
  const view = toPlayerView({ detail, activityInput, staffName: submissions[0]?.closer_name ?? null, videoStarted: !!video });
  // Issue #143: the wizard's step states, from the D1 status columns only. The newest payment link's state, and its provider Pay now link while it can still be used (the /pay token itself is stored hashed, so it cannot be linked here).
  const current = submissions[0];
  const link = current?.status === "awaiting_payment"
    ? await database.prepare("SELECT sent_at, send_error, used_at, revoked_at, expires_at, payment_url FROM payment_links WHERE submission_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(current.id)
      .first<{ sent_at: string | null; send_error: string | null; used_at: string | null; revoked_at: string | null; expires_at: string; payment_url: string | null }>()
    : null;
  const linkState = link ? paymentLinkState(link, Date.now()) : null, usable = linkState === "sent" || linkState === "unsent" || linkState === "send_failed";
  // Review item 10: a new-flow registration at Proof uploaded or Funds received shows Steps 1 to 5 (null: the old steps).
  view.journey = { onboarding: current?.status ?? null, receipt: !!current?.has_receipt, video: video?.status ?? null, ...(video?.doneBefore ? { videoDoneBefore: true } : {}), ...(fewClipsAt ? { tooFewClips: true } : {}), payNowUrl: usable ? link?.payment_url ?? null : null, linkState };
  const tasks = await playerTasks(database, account.id);
  if (tasks) view.journey.tasks = tasks;
  // Owner, 18 Nov: My profile has no Intake tab, so the player's intake is not built and not in the payload (plan 0086 had CV + highlights and Shortlist only).
  return { status: "ready", detail: view };
}

/**
 * The wizard steps of the signed-in player's own record, for the sidebar on every player page (issue #143). The same gate as `getOwnPlayerDetail` (`resolveOwnContact`:
 * linked, valid contact ID, email match, the portal-only check) and the same status columns, without the rest of the record. The profile is the D1 contact copy when there
 * is one; GHL is read only when there is no copy, as for Home. Not ready: the steps of a profile being set up, as Home shows them.
 */
export async function getOwnPlayerSteps(config: GhlConfig, database: D1Database, account: OwnAccount, resolved?: OwnContact): Promise<WizardStep[]> {
  return (await getOwnPlayerJourney(config, database, account, resolved)).steps;
}

/** Issue #368: the wizard's steps with the statuses they come from (the journey tracker reads both), and the CV form's ready sections while the CV is not sent. */
export type OwnJourney = { steps: WizardStep[]; input: WizardInput; cvSections: { done: number; total: number } | null };
export async function getOwnPlayerJourney(config: GhlConfig, database: D1Database, account: OwnAccount, resolved?: OwnContact): Promise<OwnJourney> {
  const own = resolved ?? await resolveOwnContact(config, database, account);
  if (own.status !== "ready") { const input = playerWizardInput(undefined); return { steps: wizardSteps(input), input, cvSections: null }; }
  const [submission, cv, video, tasks, fewClipsAt] = await Promise.all([
    database.prepare("SELECT status FROM onboarding_submissions WHERE player_account_id = ? AND ghl_contact_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(account.id, own.contactId).first<{ status: RegistrationStatus }>(),
    cvSummary(database, own.contactId),
    videoSummary(database, own.contactId),
    playerTasks(database, account.id),
    tooFewClipsAt(database, account.id),
  ]);
  const input = playerWizardInput({ journey: { onboarding: submission?.status ?? null, video: video?.status ?? null, videoDoneBefore: !!video?.doneBefore, tooFewClips: !!fewClipsAt, tasks }, cv, player: own.player });
  // The CV form's answers are read only while the CV is still the player's to send (the stored draft, else the GHL prefill the form starts from).
  const answers = cvSent(input.cv) || input.cv === "own_failed" ? null
    // Issue #334: the same prefill builder as the form (without the pre-call PDF, which only the form imports), so the section count matches what the player sees.
    : await database.prepare("SELECT answers, revision FROM player_cv_answers WHERE contact_id = ?").bind(own.contactId).first<{ answers: string; revision: number }>()
      .then(async row => (row && row.revision > 0 ? readCvAnswers(row.answers) : (await cvPrefillFor(database, own, account)).answers)).catch(() => null);
  return { steps: wizardSteps(input), input, cvSections: answers ? cvSectionsDone(answers) : null };
}

/** The page's data from one player's GHL fields, the player's D1 status and the given registrations (newest first). `anonymised` (issue #727) is staff only. */
async function compose(database: D1Database, profile: GhlPlayerDetail, contactId: string, submissions: readonly SubmissionRow[], anonymised = false): Promise<{ detail: PlayerDetail; activityInput: ActivityInput; partners: PartnerRef[] }> {
  const ids = submissions.map(row => row.id), marks = ids.map(() => "?").join(",");
  const many = async <T,>(sql: string) => (ids.length ? (await database.prepare(sql).bind(...ids).all<T>()).results : []);
  const [decisions, links, payments, pauses, cv, list, uploads, withdrawals, partners] = await Promise.all([
    many<{ id: string; decision: ActivityInput["decisions"][number]["decision"]; decided_at: string; actor_name: string | null }>(`SELECT d.id, d.decision, d.decided_at, a.name AS actor_name FROM onboarding_decisions d LEFT JOIN account a ON a.id = d.actor_user_id WHERE d.submission_id IN (${marks})`),
    many<{ id: string; sent_at: string }>(`SELECT id, sent_at FROM payment_links WHERE sent_at IS NOT NULL AND submission_id IN (${marks})`),
    // One line per entry (the debit side). A reversal counts only when it undoes a reported payment; the reversal of its verification and price edits are not events.
    many<{ entry_id: string; entry_type: ActivityInput["payments"][number]["type"]; amount_minor: number; currency: string; created_at: string; reverses_payment: number; entry_key: string | null }>(`SELECT p.entry_id, p.entry_type, p.amount_minor, p.currency, p.created_at, p.entry_key,
        COALESCE((SELECT r.entry_type FROM payments r WHERE r.entry_id = p.related_entry_id LIMIT 1) = 'payment_reported', 0) AS reverses_payment
      FROM payments p WHERE p.side = 'debit' AND p.entry_type IN ('payment_reported', 'payment_verified', 'reversal') AND p.submission_id IN (${marks})`),
    database.prepare("SELECT id, reason, started_at, resumed_at FROM player_pause WHERE contact_id = ? ORDER BY started_at DESC").bind(contactId).all<{ id: string; reason: string; started_at: string; resumed_at: string | null }>().then(result => result.results),
    // Review round 5, item 2: a held player's CV is flagged so the page does not link to CV Review before Funds received.
    Promise.all([cvSummary(database, contactId), isHeld(database, contactId)]).then(([summary, held]) => (summary && held ? { ...summary, held: true } : summary)),
    // The list comes from D1 only, never from GHL's tags or Program Status (plan 0083 PR B step 4).
    playerStatus(database, contactId),
    // The player's own uploads: a CV file sent for the check, and highlight footage sent (or sent again after files were marked missing).
    database.prepare(`SELECT 'cv-' || rowid AS id, 'cv' AS kind, created_at AS at FROM player_cv_events WHERE contact_id = ? AND to_status = 'own_check'
      UNION ALL SELECT 'video-' || e.id, 'video', e.created_at FROM player_video_events e JOIN player_videos v ON v.id = e.video_id WHERE v.ghl_contact_id = ? AND e.to_status = 'uploaded'`)
      .bind(contactId, contactId).all<{ id: string; kind: "cv" | "video"; at: string }>().then(result => result.results),
    // Issue #163: the player's deleted CVs and withdrawn highlight submissions.
    playerWithdrawals(database, contactId),
    // Issue #140: the partners come from D1 (player_partners), not from GHL's Partner Access.
    playerPartners(database, contactId),
  ]);
  const player = { ...profile, list, partners: partners.map(partner => partner.name) };
  const current = submissions[0];
  const summary = current ? await newFlowSummary(database, current.id) ?? summarize(await loadLedger(database, current.id)) : null;
  const label = paymentStatusLabel(summary);
  const submission = current ? { id: current.id, status: current.status, submittedAt: current.submitted_at } : null;
  const open = pauses.find(row => row.resumed_at === null);
  const activityInput: ActivityInput = {
    submissions: submissions.map(row => ({ id: row.id, submittedAt: row.submitted_at, resubmittedFrom: row.resubmitted_from, closerName: row.closer_name ?? row.submitted_by_email })),
    decisions: decisions.map(row => ({ id: row.id, decision: row.decision, decidedAt: row.decided_at, actorName: row.actor_name })),
    links: links.map(row => ({ id: row.id, sentAt: row.sent_at })),
    payments: payments.map(row => ({ entryId: row.entry_id, type: row.entry_type, amountMinor: row.amount_minor, currency: row.currency, createdAt: row.created_at, reversesPayment: row.reverses_payment === 1, entryKey: row.entry_key })),
    pauses: pauses.map(row => ({ id: row.id, startedAt: row.started_at, resumedAt: row.resumed_at, reason: row.reason })),
    uploads,
    withdrawals,
  };
  // A CV file attached again after the anonymise is a real file, so it is not called removed.
  const cvRemoved = anonymised && !cv?.hasFile;
  const detail: PlayerDetail = {
    player, submission,
    closer: current && (current.closer_name ?? current.submitted_by_email) ? { name: (current.closer_name ?? current.submitted_by_email)! } : null,
    payment: summary && summary.priceMinor > 0 ? { label, priceMinor: summary.priceMinor, verifiedMinor: summary.verifiedMinor, remainingMinor: summary.remainingMinor, currency: summary.currency } : null,
    pause: open ? { reason: open.reason, startedAt: open.started_at } : null,
    guardian: null,
    doneVideoUrl: await doneVideoLink(database, contactId),
    cv, ...(cvRemoved ? { cvRemoved } : {}),
    activity: activityFrom(activityInput),
    nextAction: nextActionFor({ submission, payment: label, player, cv, cvRemoved }),
  };
  return { detail, activityInput, partners };
}
