import { ANONYMISED_NAME, EXPORT_FORMAT, EXPORT_RATE_LIMIT, PRIVACY_COPY, PRIVACY_VERSION, anonymisedEmail, exportFileName, playerAnswers, receiptNames } from "@/lib/privacy";
import type { DeletionStatus } from "@/lib/privacy";
import { isPublicPhotoKey } from "@/lib/cv-answers";
import { playerPhotoPrefix } from "@/lib/player-photo";
import { letterFileName } from "@/lib/letter-file-name";
import { clearPasswordStatements } from "./credentials";
import { readGuardian } from "./guardian";
import { markedVersion } from "./letter-store";
import { NEXT_WINDOW_AUDIT_FIELDS } from "@/lib/next-window";
import { anonymiseSubmissionStatement, deleteFilesUnder } from "./on-hold-purge";
import type { ReceiptFiles } from "./on-hold-purge";
import { withinRateLimit } from "./onboarding";
import { readPlayerPhoto } from "./player-photo";
import { ownContactIds } from "./contact-ownership";
import { requireSameOrigin } from "./security";
import { can } from "@/lib/permissions";
import { shortlistPrivacyStatements } from "./shortlist-form";
import { exportTooFewClips, tooFewClipsPrivacyStatements } from "./too-few-clips";
import { anonymiseReferrals, exportReferrals } from "./referrals";
import { anonymiseReferralRewards, exportReferralRewards } from "./referral-rewards";
import { PORTAL_REFUSALS, actsAsGuardian } from "@/lib/portal-context";

/*
 * Issue #279: GDPR basics on the server (migration 0069). Consent records, the player's own data export, the deletion request and the admin's manual "Anonymise player".
 * Every player read is keyed by the session's account id, never by an id from the URL or the body. Logs carry an event name only, never names or emails.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const NO_STORE = { "cache-control": "no-store" };
const answer = (body: Record<string, unknown>, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
type SessionUser = { id: string; role: string; status: string; mustChangePassword?: boolean | null; actorId?: string } | null | undefined;

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Export

const marks = (values: readonly unknown[]) => values.map(() => "?").join(",");
async function rowsIn<T>(database: D1Database, sql: string, ids: readonly string[], ...before: unknown[]): Promise<T[]> {
  if (!ids.length) return [];
  return (await database.prepare(sql.replace("(?ids)", `(${marks(ids)})`)).bind(...before, ...ids).all<T>()).results;
}
const parsed = (text: string | null | undefined): unknown => { try { return text ? JSON.parse(text) : null; } catch { return null; } };

export type FileEntry = { name: string; kind: string; href: string | null };
export type PlayerExport = { format: string; exportedAt: string; privacyVersion: string; [section: string]: unknown };

/**
 * The registrations, contacts and videos that belong to this account. Shared by the export and the anonymise, so both see the same player.
 * Which contacts are provably its own: `ownContactIds` (issue #722).
 * `keptContactIds`: the other contacts on its registrations, which the anonymise leaves as is and names to the admin.
 */
async function ownership(database: D1Database, accountId: string) {
  const { results: submissions } = await database.prepare("SELECT id, ghl_contact_id FROM onboarding_submissions WHERE player_account_id = ?").bind(accountId).all<{ id: string; ghl_contact_id: string | null }>();
  const linked = await database.prepare("SELECT contact_id FROM player_account_contacts WHERE account_id = ?").bind(accountId).first<{ contact_id: string }>();
  const candidates = [...new Set([...(linked ? [linked.contact_id] : []), ...submissions.map(row => row.ghl_contact_id).filter((id): id is string => !!id)])];
  const own = await ownContactIds(database, accountId, candidates);
  const contactIds = candidates.filter(id => own.has(id)), keptContactIds = candidates.filter(id => !own.has(id));
  const videoIds = (await rowsIn<{ id: string }>(database, "SELECT id FROM player_videos WHERE ghl_contact_id IN (?ids)", contactIds)).map(row => row.id);
  return { submissionIds: submissions.map(row => row.id), contactIds, videoIds, keptContactIds };
}

/**
 * Everything the portal holds about the signed-in player, as JSON: profile, registrations (without the closer's payment notes and decision reasons), plans, payments,
 * invoices, plan and CV/video events (kind, status and time only: no staff notes), CV answers, the Shortlist form (issue #702: answers and dates) and its unsent draft (issue #769), the "not enough clips yet" marks (issue #822),
 * the next window's placed setting and own price (issue #794), referral rewards (issue #796), guardian, consents, deletion
 * requests and a list of their files, with links to
 * the player's own file routes. Never another player's rows: every query is keyed by this account or by ids read from this account's own rows.
 */
export async function exportPlayerData(database: D1Database, accountId: string, now = Date.now()): Promise<PlayerExport | null> {
  const account = await database.prepare("SELECT id, name, email, whatsapp, createdAt FROM account WHERE id = ? AND role = 'player'").bind(accountId).first<Record<string, unknown>>();
  if (!account) return null;
  const { submissionIds, contactIds, videoIds } = await ownership(database, accountId);
  const [submissions, plans, payments, invoices, billing, callBilling, planEvents, goals, cvAnswers, cvs, cvVersions, cvEvents, videos, videoEvents, videoFiles, clips, opportunityRequests, presentations, declines, guarantee, consents, deletions, letters, guardian] = await Promise.all([
    rowsIn<{ id: string; submitted_at: string; status: string; player_email: string; guardian_email: string | null; answers_json: string; files_json: string }>(database,
      "SELECT id, submitted_at, status, player_email, guardian_email, answers_json, files_json FROM onboarding_submissions WHERE id IN (?ids) ORDER BY submitted_at", submissionIds),
    rowsIn<Record<string, unknown>>(database, `SELECT submission_id, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, split_first_minor, split_second_minor,
      split_due_date, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, terms_accepted_at, terms_version, letter_sent_at, funds_received_at, created_at
      FROM payment_plans WHERE submission_id IN (?ids)`, submissionIds),
    rowsIn<Record<string, unknown>>(database, `SELECT submission_id, seq, method, amount_minor, currency, received_on, uploaded_at, recorded_at, rejected_at, voided_at, file_type
      FROM plan_payments WHERE submission_id IN (?ids) ORDER BY submission_id, seq, created_at`, submissionIds),
    rowsIn<{ payment_id: string; invoice_number: string | null; issued_at: string | null; amount_minor: number; currency: string; status: string }>(database,
      "SELECT payment_id, invoice_number, issued_at, amount_minor, currency, status FROM plan_invoices WHERE submission_id IN (?ids) ORDER BY seq", submissionIds),
    rowsIn<Record<string, unknown>>(database, "SELECT legal_name, street, city, postcode, country, email, submitted_at FROM invoice_details WHERE account_id = ? AND submission_id IN (?ids)", submissionIds, accountId),
    // Issue #686: the Billing details the closer typed on the call (the address the invoice screen filled first).
    rowsIn<Record<string, unknown>>(database, "SELECT street, city, postcode, country, updated_at FROM plan_billing WHERE submission_id IN (?ids)", submissionIds),
    rowsIn<Record<string, unknown>>(database, "SELECT kind, at FROM plan_events WHERE submission_id IN (?ids) ORDER BY at", submissionIds),
    rowsIn<Record<string, unknown>>(database, "SELECT move_key, move_other, purposes_json, purpose_other, regions_json, struggles_json, struggle_other, updated_at FROM player_goals WHERE submission_id IN (?ids)", submissionIds),
    rowsIn<{ answers: string; submitted_answers: string | null; submitted_at: string | null; updated_at: string }>(database, "SELECT answers, submitted_answers, submitted_at, updated_at FROM player_cv_answers WHERE contact_id IN (?ids)", contactIds),
    rowsIn<{ status: string; file_name: string | null; approved_at: string | null; source: string }>(database, "SELECT status, source, file_name, approved_at FROM player_cvs WHERE contact_id IN (?ids)", contactIds),
    rowsIn<{ version_number: number; file_name: string; created_at: string }>(database, "SELECT version_number, file_name, created_at FROM player_cv_versions WHERE contact_id IN (?ids) ORDER BY version_number", contactIds),
    rowsIn<Record<string, unknown>>(database, "SELECT to_status AS status, created_at AS at FROM player_cv_events WHERE contact_id IN (?ids) ORDER BY created_at", contactIds),
    rowsIn<Record<string, unknown>>(database, "SELECT status, created_at, approved_at FROM player_videos WHERE id IN (?ids)", videoIds),
    rowsIn<Record<string, unknown>>(database, "SELECT to_status AS status, created_at AS at FROM player_video_events WHERE video_id IN (?ids) ORDER BY created_at", videoIds),
    rowsIn<{ kind: string; title: string | null; created_at: string }>(database, "SELECT kind, title, created_at FROM player_video_files WHERE video_id IN (?ids) AND kind != 'capcut' ORDER BY created_at", videoIds),
    database.prepare("SELECT title, url, status, created_at FROM player_extra_clips WHERE account_id = ? ORDER BY created_at").bind(accountId).all<{ title: string; url: string; status: string; created_at: string }>().then(result => result.results),
    database.prepare("SELECT opportunity_id, status, created_at FROM opportunity_requests WHERE account_id = ? ORDER BY created_at").bind(accountId).all<Record<string, unknown>>().then(result => result.results),
    database.prepare("SELECT kind, shown, channel, first_presented_at, matched_at FROM opportunity_presentations WHERE account_id = ? ORDER BY first_presented_at").bind(accountId).all<Record<string, unknown>>().then(result => result.results),
    database.prepare("SELECT action, reason, note, shown, created_at, decision, decided_at FROM opportunity_declines WHERE account_id = ? ORDER BY created_at").bind(accountId).all<Record<string, unknown>>().then(result => result.results),
    database.prepare("SELECT status, changed_at, reason FROM player_guarantee WHERE account_id = ?").bind(accountId).first<Record<string, unknown>>(),
    // Issue #791: the set-password tick is in its own table.
    rowsIn<Record<string, unknown>>(database, `SELECT kind, version, accepted_at, respondent, respondent = 'guardian' AS guardian_agreed FROM account_consents WHERE account_id = ?
      UNION ALL SELECT kind, version, accepted_at, respondent, guardian_agreed FROM privacy_consents WHERE account_id = ? OR submission_id IN (?ids) ORDER BY accepted_at`, submissionIds.length ? submissionIds : [""], accountId, accountId),
    database.prepare("SELECT status, requested_at, handled_at FROM deletion_requests WHERE account_id = ? ORDER BY requested_at").bind(accountId).all<Record<string, unknown>>().then(result => result.results),
    rowsIn<{ object_key: string; answers_json: string }>(database, "SELECT f.object_key, s.answers_json FROM letter_files f JOIN onboarding_submissions s ON s.id = f.submission_id WHERE f.submission_id IN (?ids)", submissionIds),
    readGuardian(database, accountId),
  ]);
  // Issue #375: the player's own group messages (their text only, never another member's), with the group's name; a deleted one shows as deleted, with no text.
  // Issue #702: the player's own Shortlist form answers and their dates: only a row this account owns (`account_id`), the rows the anonymise deletes. An old registration can
  // point at a contact shared through guardian matching, so a match on the contact alone could be another player's row.
  const { results: shortlistForms } = await database.prepare(`SELECT answers_json, submitted_at, grandfathered_at, updated_at FROM shortlist_forms
    WHERE account_id = ? ORDER BY updated_at`).bind(accountId)
    .all<{ answers_json: string; submitted_at: string | null; grandfathered_at: string | null; updated_at: string }>();
  // Issue #769: the account's own unsent drafts, by the same rule.
  const { results: shortlistDrafts } = await database.prepare("SELECT answers_json, updated_at FROM shortlist_drafts WHERE account_id = ? ORDER BY updated_at").bind(accountId)
    .all<{ answers_json: string; updated_at: string }>();
  // Issue #822: each time the player said they have too few clips, and when their footage ended it.
  const tooFewClips = await exportTooFewClips(database, accountId);
  // Issue #794: what an admin set for the player's next window.
  const nextWindow = await database.prepare("SELECT placed, price_minor, updated_at FROM player_next_window WHERE account_id = ?").bind(accountId).first<{ placed: string; price_minor: number | null; updated_at: string }>();
  // Issue #795: the player's own applications through a referral link, without who referred them (admins only).
  const referralApplications = await exportReferrals(database, accountId, contactIds);
  // Issue #796: what they earned as a referrer, without who the friends are (under 18 only a line that the guardian has them), and their own paid upgrade.
  const referralRewards = await exportReferralRewards(database, accountId, now);
  const { results: groupMessages } = await database.prepare(`SELECT g.name AS group_name, m.body, m.created_at, m.deleted_at FROM group_messages m JOIN message_groups g ON g.id = m.group_id
    WHERE m.sender_account_id = ? ORDER BY m.created_at`).bind(accountId).all<{ group_name: string; body: string; created_at: string; deleted_at: string | null }>();

  const photo = await readPlayerPhoto(database, accountId);
  const files: FileEntry[] = [
    ...(photo ? [{ name: "Profile photo", kind: "profile photo", href: photo }] : []),
    ...submissions.flatMap(row => receiptNames(row.files_json).map(name => ({ name, kind: "payment receipt", href: null }))),
    ...cvs.filter(row => row.file_name).map(row => ({ name: row.file_name!, kind: "CV", href: "/api/player/cv/file" })),
    ...cvVersions.map(row => ({ name: row.file_name, kind: `CV version ${row.version_number}`, href: null })),
    ...videoFiles.map(row => ({ name: row.title || row.kind, kind: `video ${row.kind}`, href: null })),
    ...clips.map(row => ({ name: row.title || "Clip", kind: "extra clip", href: null })),
    ...letters.map(row => ({ name: letterFileName(row.answers_json, markedVersion(row.object_key)), kind: "letter", href: "/api/player/letter" })),
    ...invoices.filter(row => row.invoice_number).map(row => ({ name: `Invoice ${row.invoice_number}.pdf`, kind: "invoice", href: `/api/player/invoices/${encodeURIComponent(row.payment_id)}` })),
  ];
  return {
    format: EXPORT_FORMAT, exportedAt: new Date(now).toISOString(), privacyVersion: PRIVACY_VERSION,
    profile: account,
    guardian,
    registrations: submissions.map(row => ({ id: row.id, submittedAt: row.submitted_at, status: row.status, playerEmail: row.player_email, guardianEmail: row.guardian_email, answers: playerAnswers(row.answers_json) })),
    plans, payments, invoices: invoices.map(row => ({ invoiceNumber: row.invoice_number, issuedAt: row.issued_at, amountMinor: row.amount_minor, currency: row.currency, status: row.status })), invoiceDetails: billing, billingFromCall: callBilling,
    goals: goals.map(row => ({ ...row, purposes_json: parsed(row.purposes_json as string), regions_json: parsed(row.regions_json as string), struggles_json: parsed(row.struggles_json as string) })),
    cvAnswers: cvAnswers.map(row => ({ answers: parsed(row.answers), submittedAnswers: parsed(row.submitted_answers), submittedAt: row.submitted_at, updatedAt: row.updated_at })),
    cv: cvs.map(row => ({ status: row.status, source: row.source, approvedAt: row.approved_at })),
    videos, events: { plan: planEvents, cv: cvEvents, video: videoEvents },
    extraClips: clips, opportunityRequests, opportunitiesShown: presentations, opportunityDeclines: declines, guarantee: guarantee ?? { status: "active" }, consents, deletionRequests: deletions, files,
    shortlistForm: shortlistForms.map(row => ({ answers: parsed(row.answers_json), submittedAt: row.submitted_at, grandfatheredAt: row.grandfathered_at, updatedAt: row.updated_at })),
    shortlistDraft: shortlistDrafts.map(row => ({ answers: parsed(row.answers_json), updatedAt: row.updated_at })),
    tooFewClips,
    nextWindow: nextWindow && { placed: nextWindow.placed, priceMinor: nextWindow.price_minor, updatedAt: nextWindow.updated_at },
    referralApplications, referralRewards,
    groupMessages: groupMessages.map(row => ({ group: row.group_name, body: row.deleted_at ? null : row.body, sentAt: row.created_at, deletedAt: row.deleted_at })),
  };
}

/** A same-origin GET: the Origin header when the browser sends one, else Sec-Fetch-Site (same-origin fetches and downloads). Anything else (another site, no headers) is refused. */
export function requireSameOriginGet(request: Request) {
  if (request.headers.get("origin")) { requireSameOrigin(request); return; }
  if (request.headers.get("sec-fetch-site") !== "same-origin") throw new Response("Forbidden", { status: 403 });
}

/** Issue #605: the export and the deletion request stay with the player. A guardian (a player seen through the guardian's own session: `actorId` is another account) is refused here too, not only at the API boundary (`playerOnlySurface`). */
const playerProblem = (user: SessionUser) => !user || user.status !== "active" ? answer({ error: "Sign in required." }, 401) : actsAsGuardian(user) ? answer({ error: PORTAL_REFUSALS.player_only }, 403) : !can(user, "player.self") || user.mustChangePassword ? answer({ error: "Not allowed." }, 403) : null;

/** GET /api/player/privacy/export: the signed-in player's own data as a JSON download. Same origin, players only, EXPORT_RATE_LIMIT per hour. */
export async function exportRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: SessionUser): Promise<Response> {
  try { requireSameOriginGet(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const problem = playerProblem(user);
  if (problem) return problem;
  const now = (deps.now ?? Date.now)();
  try {
    if (!await withinRateLimit(deps.database, user!.id, now, "privacy-export", EXPORT_RATE_LIMIT)) return answer({ error: PRIVACY_COPY.tooMany }, 429, { "retry-after": "3600" });
    const data = await exportPlayerData(deps.database, user!.id, now);
    if (!data) return answer({ error: "Not allowed." }, 403);
    return new Response(JSON.stringify(data, null, 2), { headers: { ...NO_STORE, "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${exportFileName(data.exportedAt)}"` } });
  } catch { log("privacy_export_failed"); return answer({ error: "Your data could not be prepared. Try again." }, 500); }
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Deletion request

export const openDeletionRequest = (database: D1Database, accountId: string) =>
  database.prepare("SELECT id, requested_at FROM deletion_requests WHERE account_id = ? AND status = 'open'").bind(accountId).first<{ id: string; requested_at: string }>();

export type DeletionRequestResult = { requestedAt: string; created: boolean };

/**
 * "Ask to delete my account": one open request per player (the partial unique index). A second ask changes nothing and answers the first one's time. The first ask, in one
 * batch with the row: a `requested` event, a `privacy_deletion_requested` plan event on each of the player's registrations, and an in-app notice to every active admin.
 * Nothing is deleted: an admin anonymises by hand from the Privacy requests page.
 */
export async function requestDeletion(database: D1Database, account: { id: string; name?: string }, now = Date.now()): Promise<DeletionRequestResult> {
  const existing = await openDeletionRequest(database, account.id);
  if (existing) return { requestedAt: existing.requested_at, created: false };
  const at = new Date(now).toISOString(), id = crypto.randomUUID();
  const inserted = "EXISTS (SELECT 1 FROM deletion_requests WHERE id = ?1 AND status = 'open')";
  const name = account.name?.trim() || "A player";
  await database.batch([
    database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) SELECT ?, ?, 'open', ? WHERE NOT EXISTS (SELECT 1 FROM deletion_requests WHERE account_id = ? AND status = 'open') ON CONFLICT DO NOTHING")
      .bind(id, account.id, at, account.id),
    database.prepare(`INSERT INTO deletion_request_events(id, request_id, at, kind, actor_account_id) SELECT ?2, ?1, ?3, 'requested', ?4 WHERE ${inserted}`).bind(id, crypto.randomUUID(), at, account.id),
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT lower(hex(randomblob(16))), s.id, ?2, 'privacy_deletion_requested', ?3, '{}'
      FROM onboarding_submissions s WHERE s.player_account_id = ?3 AND ${inserted}`).bind(id, at, account.id),
    database.prepare(`INSERT INTO notifications(id, account_id, kind, title, body, href, created_at) SELECT lower(hex(randomblob(16))), a.id, 'privacy_deletion', ?2, ?3, '/privacy-requests', ?4
      FROM account a WHERE a.role = 'admin' AND a.status = 'active' AND ${inserted}`).bind(id, `${name} asked to delete their account`, "Review the request and anonymise the player when ready.", at),
  ]);
  const saved = await openDeletionRequest(database, account.id);
  return { requestedAt: saved?.requested_at ?? at, created: saved?.id === id };
}

/** POST /api/player/privacy/deletion: an active player, same origin. The account is the session's. */
export async function deletionRequestRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: (SessionUser & { name?: string }) | null | undefined): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const problem = playerProblem(user);
  if (problem) return problem;
  try {
    const result = await requestDeletion(deps.database, user!, (deps.now ?? Date.now)());
    return answer({ ok: true, requestedAt: result.requestedAt });
  } catch { log("privacy_deletion_request_failed"); return answer({ error: PRIVACY_COPY.deleteFailed }, 500); }
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Admin: list and anonymise

/** `keptContacts` (issue #722): the shared contacts the anonymise left as is, read from its event. */
export type DeletionRequestRow = { id: string; accountId: string; name: string; email: string; status: DeletionStatus; requestedAt: string; handledAt: string | null; handledBy: string | null; keptContacts: readonly string[] };
const keptContactsOf = (detail: string | null): string[] => { const kept = (parsed(detail) as { keptContacts?: unknown } | null)?.keptContacts; return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === "string") : []; };

export async function listDeletionRequests(database: D1Database): Promise<DeletionRequestRow[]> {
  const { results } = await database.prepare(`SELECT r.id, r.account_id, a.name, a.email, r.status, r.requested_at, r.handled_at, h.name AS handled_by,
      (SELECT e.detail_json FROM deletion_request_events e WHERE e.request_id = r.id AND e.kind = 'anonymised' LIMIT 1) AS anonymised_detail
    FROM deletion_requests r JOIN account a ON a.id = r.account_id LEFT JOIN account h ON h.id = r.handled_by
    ORDER BY CASE r.status WHEN 'open' THEN 0 ELSE 1 END, r.requested_at DESC`)
    .all<{ id: string; account_id: string; name: string; email: string; status: DeletionStatus; requested_at: string; handled_at: string | null; handled_by: string | null; anonymised_detail: string | null }>();
  return results.map(row => ({ id: row.id, accountId: row.account_id, name: row.name, email: row.email, status: row.status, requestedAt: row.requested_at, handledAt: row.handled_at, handledBy: row.handled_by,
    keptContacts: keptContactsOf(row.anonymised_detail) }));
}

export class PrivacyError extends Error { constructor(message: string, readonly status: number) { super(message); } }

/** The R2 folders anonymise empties: receipts, the letter, the CV (own, generated, redacted, photos) and the video files (the profile photo, issue #906, has its own). Invoices and payment proofs are kept (financial records). */
export const personalPrefixes = (submissionIds: readonly string[], contactIds: readonly string[]) => [
  ...submissionIds.flatMap(id => [`submissions/${id}/`, `letters/${id}/`]),
  ...contactIds.flatMap(id => [`cv/${id}/`, `cv-upload/${id}/`, `cv-redacted/${id}/`, `cvs/${id}/`, `videos/${id}/`]),
];

/**
 * "Anonymise player" (admin only, by hand from an open request). The same soft delete as the On hold purge (#85), for every registration of the player, plus the rest of
 * their personal data: R2 files first (a failed delete changes no row, like the purge), then the account closes and its profile photo goes (issue #906), then one batch that blanks names, emails, phone numbers, answers and free text,
 * removes guardian, file pointers, sessions and the password (`clearPasswordStatements`: the login is revoked; the account row stays, disabled, under a placeholder name), and closes the request with
 * its events. Kept: ledger amounts (`plan_payments`, `payments`, the referral rewards), invoices (`plan_invoices`, `invoice_details`, their PDFs), payment proofs and every date. GHL is not touched.
 */
export async function anonymisePlayer(deps: { database: D1Database; files: ReceiptFiles | undefined; now?: () => number }, requestId: string, admin: { id: string }) {
  const database = deps.database;
  const request = await database.prepare("SELECT r.id, r.account_id, r.status, a.role FROM deletion_requests r JOIN account a ON a.id = r.account_id WHERE r.id = ?").bind(requestId).first<{ id: string; account_id: string; status: string; role: string }>();
  if (!request) throw new PrivacyError("Request not found.", 404);
  if (request.status !== "open") throw new PrivacyError("This request is already handled.", 409);
  if (request.role !== "player") throw new PrivacyError("Only player accounts can be anonymised here.", 409);
  if (!deps.files) throw new PrivacyError("Files cannot be deleted right now. Try again later.", 503);
  const accountId = request.account_id, { submissionIds, contactIds, videoIds, keptContactIds } = await ownership(database, accountId);
  try {
    for (const prefix of personalPrefixes(submissionIds, contactIds)) await deleteFilesUnder(deps.files, prefix);
    // Issue #695: the public copy of the CV form photo lives under `cv-photos/<uuid>`, not in a folder of the player's own, so its key is read from the answers row.
    const publicKeys = (await rowsIn<{ public_photo_key: string }>(database, "SELECT public_photo_key FROM player_cv_answers WHERE contact_id IN (?ids) AND public_photo_key IS NOT NULL", contactIds)).map(row => row.public_photo_key).filter(isPublicPhotoKey);
    if (publicKeys.length) await deps.files.delete(publicKeys);
  } catch { log("privacy_anonymise_files_failed"); throw new PrivacyError("Some files could not be deleted, so nothing was changed. Try again.", 500); }

  const at = new Date((deps.now ?? Date.now)()).toISOString();
  // Issue #906: the profile photo is the account's, not a contact's, and the player can save one at any moment. The account closes first: a photo saved before that is in the folder that is
  // emptied next, and one on its way is refused by its own write (`status <> 'disabled'`). A failed delete leaves the request open, so the admin tries again.
  // A file stored after this, whose upload could not delete it, goes with the 15-minute cron (`sweepPlayerPhotos`).
  await database.prepare("UPDATE account SET status = 'disabled', image = NULL, updatedAt = ? WHERE id = ?").bind(at, accountId).run();
  try { await deleteFilesUnder(deps.files, playerPhotoPrefix(accountId)); }
  catch { log("privacy_anonymise_photo_failed"); throw new PrivacyError("The account is closed, but the profile photo could not be deleted. Try again to finish.", 500); }

  const subs = marks(submissionIds), contacts = marks(contactIds), videos = marks(videoIds);
  const inSubs = (sql: string) => submissionIds.length ? [database.prepare(sql.replace("(?ids)", `(${subs})`)).bind(...submissionIds)] : [];
  const inContacts = (sql: string) => contactIds.length ? [database.prepare(sql.replace("(?ids)", `(${contacts})`)).bind(...contactIds)] : [];
  await database.batch([
    database.prepare("UPDATE deletion_requests SET status = 'anonymised', handled_at = ?, handled_by = ? WHERE id = ? AND status = 'open'").bind(at, admin.id, requestId),
    anonymiseReferrals(database, accountId, contactIds),
    anonymiseReferralRewards(database, accountId),
    ...submissionIds.map(id => anonymiseSubmissionStatement(database, id, at)),
    ...inSubs(`UPDATE payment_plans SET payer_name = '', payer_email = '', payer_whatsapp = '', profile_json = NULL, letter_snapshot_json = NULL, letter_goal = NULL, pathway_text = NULL,
      invite_link = NULL, parent_invite_link = NULL, updated_at = '${at}' WHERE submission_id IN (?ids)`),
    ...inSubs("UPDATE player_goals SET move_other = NULL, purpose_other = NULL, struggle_other = NULL, letter_opening = NULL, other_problem_line = NULL, other_fix_line = NULL WHERE submission_id IN (?ids)"),
    ...inSubs("UPDATE contact_log SET body = '(removed)' WHERE kind = 'staff_note' AND submission_id IN (?ids)"),
    ...inSubs("DELETE FROM letter_files WHERE submission_id IN (?ids)"),
    ...inSubs("DELETE FROM plan_billing WHERE submission_id IN (?ids)"),
    // Issue #337, PR D: the plan versions point to letter PDFs under letters/<submission>/, deleted above with the rest of the prefix.
    ...inSubs("DELETE FROM plan_versions WHERE submission_id IN (?ids)"),
    ...inContacts(`UPDATE player_contacts SET first_name = '', last_name = '', email = '', contact_json = '{}', updated_at = '${at}' WHERE contact_id IN (?ids)`),
    ...inContacts("UPDATE player_cv_answers SET answers = '{}', submitted_answers = NULL, public_photo_key = NULL WHERE contact_id IN (?ids)"),
    ...inContacts(`UPDATE player_cvs SET player_name = '${ANONYMISED_NAME}', file_key = NULL, file_name = NULL, review_url = NULL, updated_at = '${at}' WHERE contact_id IN (?ids)`),
    ...inContacts("DELETE FROM player_cv_versions WHERE contact_id IN (?ids)"),
    ...inContacts("DELETE FROM cv_player_approvals WHERE contact_id IN (?ids)"),
    ...inContacts("UPDATE player_cv_events SET note = NULL, height_check = NULL WHERE contact_id IN (?ids)"),
    ...(videoIds.length ? [
      database.prepare(`UPDATE player_videos SET player_name = '${ANONYMISED_NAME}', on_screen_label = '', clip_note = '', missing_files_note = NULL, cv_url = NULL, updated_at = ? WHERE id IN (${videos})`).bind(at, ...videoIds),
      database.prepare(`DELETE FROM player_video_files WHERE video_id IN (${videos})`).bind(...videoIds),
    ] : []),
    // Issue #794: the next window's settings, and their values in the edit log; the log rows stay.
    database.prepare("DELETE FROM player_next_window WHERE account_id = ?").bind(accountId),
    ...inContacts(`UPDATE audit_events SET metadata_json = json_remove(metadata_json, '$.from', '$.to') WHERE action = 'player.edited' AND json_valid(metadata_json)
      AND json_extract(metadata_json, '$.fields[0]') IN (${Object.values(NEXT_WINDOW_AUDIT_FIELDS).map(field => `'${field}'`).join(",")}) AND json_extract(metadata_json, '$.contactId') IN (?ids)`),
    database.prepare("DELETE FROM player_extra_clips WHERE account_id = ?").bind(accountId),
    // Issue #702: the account's own Shortlist form rows, their log and the admins' bell notices about them (never another account's form on a shared contact).
    ...shortlistPrivacyStatements(database, accountId),
    ...tooFewClipsPrivacyStatements(database, accountId),
    // Issue #862: the team's notes on the player's opportunity requests. The decisions stay (what was set, when and by whom).
    database.prepare("UPDATE opportunity_request_decisions SET note = NULL WHERE note IS NOT NULL AND request_id IN (SELECT id FROM opportunity_requests WHERE account_id = ?)").bind(accountId),
    database.prepare("DELETE FROM guardian_contacts WHERE player_profile_id IN (SELECT id FROM player_profiles WHERE user_id = ?)").bind(accountId),
    database.prepare("DELETE FROM player_profiles WHERE user_id = ?").bind(accountId),
    database.prepare("DELETE FROM session WHERE userId = ?").bind(accountId),
    ...clearPasswordStatements(database, accountId),
    database.prepare("DELETE FROM sign_in_sessions WHERE account_id = ?").bind(accountId),
    database.prepare("DELETE FROM notifications WHERE account_id = ?").bind(accountId),
    // Issue #375: out of every group, and their group messages cleared like a deleted message (the rows stay, so each conversation still reads in order).
    database.prepare("DELETE FROM message_group_members WHERE account_id = ?").bind(accountId),
    database.prepare("UPDATE group_messages SET body = '', sender_name = NULL, deleted_at = COALESCE(deleted_at, ?), deleted_by = COALESCE(deleted_by, ?) WHERE sender_account_id = ?").bind(at, admin.id, accountId),
    database.prepare("UPDATE account SET name = ?, email = ?, image = NULL, whatsapp = NULL, status = 'disabled', updatedAt = ? WHERE id = ?").bind(ANONYMISED_NAME, anonymisedEmail(accountId), at, accountId),
    database.prepare("INSERT INTO deletion_request_events(id, request_id, at, kind, actor_account_id, detail_json) VALUES (?, ?, ?, 'anonymised', ?, ?)")
      .bind(crypto.randomUUID(), requestId, at, admin.id, JSON.stringify({ registrations: submissionIds.length, contacts: contactIds.length, keptContacts: keptContactIds })),
    ...inSubs(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT lower(hex(randomblob(16))), id, '${at}', 'privacy_anonymised', '${admin.id.replaceAll("'", "''")}', '{}' FROM onboarding_submissions WHERE id IN (?ids)`),
    database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json) VALUES (?, ?, 'player.anonymised', ?, '{}')").bind(crypto.randomUUID(), admin.id, accountId),
  ]);
  return { anonymisedAt: at, keptContacts: keptContactIds };
}

/** POST /api/privacy-requests/<id>/anonymise: admins only, same origin. */
export async function anonymiseRoute(request: Request, deps: { database: D1Database; files: ReceiptFiles | undefined; now?: () => number }, user: SessionUser, requestId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  if (!user || user.status !== "active") return answer({ error: "Sign in required." }, 401);
  if (!can(user, "privacy.requests") || user.mustChangePassword) return answer({ error: "Not allowed." }, 403);
  try { return answer({ ok: true, ...await anonymisePlayer(deps, requestId, user) }); }
  catch (error) {
    if (error instanceof PrivacyError) return answer({ error: error.message }, error.status);
    log("privacy_anonymise_failed");
    return answer({ error: "The player could not be anonymised. Try again." }, 500);
  }
}
