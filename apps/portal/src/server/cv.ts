import { guardianActorLabel, isGuardianRole } from "@/lib/portal-context";
import { actorIdOf } from "@/lib/portal-context";
import { CV_OWN_UPLOAD_REMOVED, CV_PREFILL_UPLOADED, CV_REVIEW_URL_MESSAGE, checkCvFile, cvAdminMoveSchema, cvCan, cvDecisionSchema, cvFlow, cvFormAddress, cvReviewUrl, cvRevisionBy, cvRule } from "@/lib/cv";
import type { CvAction, CvActor, CvFlow, CvMailKind, CvMailResult, CvQueueRow, CvReview, CvRule, CvSource, CvStatus, CvStoredStatus, PlayerCv } from "@/lib/cv";
import { cvApprovedMail, cvFailedMail, cvReadyMail, cvUpdatedMail } from "@/lib/cv-mail";
import { CV_LINK_AFTER_LABEL, CV_LINK_AUDIT_ACTION, CV_LINK_NOT_SWITCHED_ACTION } from "@/lib/cv-link-switch";
import type { CvLinkAfterReason, CvLinkHistoryEntry } from "@/lib/cv-link-switch";
import { MailRefusedError, mailAllowed } from "@/lib/mail-guard";
import { cleanFileName } from "@/lib/receipt";
import { cvDeletable, cvFileIdOf } from "@/lib/withdrawals";
import type { AppEnvironment } from "@/lib/version";
import { readCvAnswers } from "@/lib/cv-answers";
import { cvPrefillFor } from "./cv-prefill";
import { accountKeptSql, isRemovedCv, removedCvSql, startCleanStatements } from "./cv-removed";
import { CV_REPLACED_NOTE, CV_UPDATE_NOT_APPROVED, CV_UPDATE_NOT_OPEN, cvUpdateDeclineSchema } from "@/lib/live-self-service";
import type { CvUpdateRequest } from "@/lib/live-self-service";
import { HEIGHT_CHECK_REQUIRED, HEIGHT_CHECK_REQUIRED_UPLOAD, cvHeightFlag, heightCheckLine } from "@/lib/height-flag";
import type { Mailer } from "./approval-notice";
import { newCvKey, storeCvFile } from "./cv-files";
import { cvAdminNotices, cvEventKey, cvMoved, cvPlayerNotice } from "./cv-notices";
import { adminUploadVersionStatement, listCvVersions } from "./cv-versions";
import { appEnvironment } from "./environment";
import { getPlayer } from "./ghl";
import type { GhlConfig } from "./ghl";
import { WAITING_FOR_FUNDS, isHeld, notHeldSql, waitingForFunds, waitingForFundsSql } from "./held-players";
import { isPortalOnly, portalProfile, resolveOwnContact } from "./own-contact";
import { workOpenFor } from "./invoice-details";
import { WORK_LOCKED_MESSAGE } from "@/lib/invoice";
import type { OwnAccount } from "./own-contact";
import { envValue } from "./runtime-env";
import { logPlayerMail, logPlayerMailProblem, unconfiguredKind } from "./player-mail-evidence";
import { recipients, sendOnce } from "./mail-once";
import { contactNotFullyPaid } from "./plan-paid";
import { deliverPlayerMail } from "./player-event-mail";

/*
 * The CV workflow's reads and moves (plan 0075). Every move is one D1 batch: the event and the change, both conditional on the status the move started from, so a double click or a stale page changes nothing and gets a 409.
 * A player's contact always comes from the session through `resolveOwnContact`; no player function takes a contact ID. Nothing here writes to GHL: the only GHL calls are reads, of the player's own contact and of the address for the email.
 */
export class CvError extends Error { constructor(message: string, readonly status: number) { super(message); } }

export type CvRow = { contact_id: string; player_account_id: string; player_name: string; source: CvSource; status: CvStoredStatus; file_key: string | null; file_name: string | null; review_url: string | null; approved_at: string | null; created_at: string; updated_at: string };

const STALE = "This CV has already moved on. Reload the page to see where it stands.";
const NOT_READY = "Your CV cannot be changed here. Contact the FUTXPERFORM team.";
const NEW_ANSWERS = "The player sent new answers since this page loaded. Reload the page, then upload the PDF made from the new answers.";
/** Issue #653: a portal CV is approved after its PDF is uploaded and the player has checked it, never straight from For Review. */
export const CV_UPLOAD_FIRST = "Upload the generated PDF first. The player checks it, then approves it.";
/**
 * The SQL condition that the CV is still the kind it was when the table's row was looked up (issue #164): a legacy CV has no portal answers, a portal CV has them. The flow is read before
 * the batch; the guard makes the batch re-check it, so a player's first send in between changes nothing and the admin gets a 409.
 */
const flowGuard = (contactId: string, flow: CvFlow): NonNullable<Move["guard"]> => ({ sql: `${flow === "portal" ? "EXISTS" : "NOT EXISTS"} (SELECT 1 FROM player_cv_answers WHERE contact_id = ? AND portal_flow = 1)`, values: [contactId] });

export const readCv = (database: D1Database, contactId: string) => database.prepare("SELECT * FROM player_cvs WHERE contact_id = ?").bind(contactId).first<CvRow>();

/** Issue #727: the CV as its player and every write see it: a removed one (anonymised player) is no CV. */
export const readOpenCv = async (database: D1Database, contactId: string) => {
  const row = await readCv(database, contactId);
  return row && !isRemovedCv(row) ? row : null;
};
const REMOVED = "This CV was removed when the player was anonymised.";

/** SQL for an approved CV's version (issue #87): the number of approvals, at least 1. `contact` is the SQL expression of the contact id. */
export const cvVersionSql = (contact: string) => `max(1, (SELECT COUNT(*) FROM player_cv_events ve WHERE ve.contact_id = ${contact} AND ve.to_status = 'approved'))`;

/** The approved CV for the public link, or null when there is none or the version is not the current one. */
export async function publicCv(database: D1Database, contactId: string, version: number) {
  const row = await database.prepare(`SELECT c.*, ${cvVersionSql("c.contact_id")} AS version FROM player_cvs c WHERE c.contact_id = ? AND c.status = 'approved'`).bind(contactId).first<CvRow & { version: number }>();
  return row && row.version === version ? row : null;
}

/** Issue #182: the latest approved CV for the stable hosted link `/cv/<id>`, regardless of version number. */
export async function approvedCv(database: D1Database, contactId: string) {
  return database.prepare(`SELECT c.*, ${cvVersionSql("c.contact_id")} AS version, coalesce((SELECT portal_flow FROM player_cv_answers x WHERE x.contact_id = c.contact_id), 0) AS portal_flow
    FROM player_cvs c WHERE c.contact_id = ? AND c.status = 'approved'`).bind(contactId).first<CvRow & { version: number; portal_flow: number }>();
}

/** Issue #164: true for a portal CV (answers sent from the portal form, `portal_flow = 1`). No answers row is a legacy CV. */
export async function portalFlow(database: D1Database, contactId: string) {
  return (await database.prepare("SELECT portal_flow FROM player_cv_answers WHERE contact_id = ?").bind(contactId).first<{ portal_flow: number }>())?.portal_flow === 1;
}
/** The first 16 hex of SHA-256 of a PDF's storage key: which PDF a page showed (issue #164). */
export async function cvPdfRef(fileKey: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fileKey)));
  return [...digest.slice(0, 8)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Issue #654: who asked for the newest change: the status that request left says it (the table's row for that move), whoever acted, so a guardian's request is the player's. */
export async function revisionAskedBy(database: D1Database, contactId: string): Promise<CvActor | undefined> {
  const asked = await database.prepare("SELECT from_status FROM player_cv_events WHERE contact_id = ? AND to_status = 'revision_requested' ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(contactId).first<{ from_status: CvStatus }>();
  return asked ? cvRevisionBy(asked.from_status) : undefined;
}

/** The CV part of Player Detail, or null with no record. The latest note is the newest note of any move. */
export async function cvSummary(database: D1Database, contactId: string): Promise<PlayerCv | null> {
  const row = await readCv(database, contactId);
  if (!row) return null;
  const latest = await database.prepare("SELECT note FROM player_cv_events WHERE contact_id = ? AND note IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(contactId).first<{ note: string }>();
  const revisionBy = row.status === "revision_requested" ? await revisionAskedBy(database, contactId) : undefined;
  const version = row.status === "approved" ? (await database.prepare(`SELECT ${cvVersionSql("?")} AS version`).bind(contactId).first<{ version: number }>())?.version ?? 1 : undefined;
  const portal = await portalFlow(database, contactId), ref = row.status === "ready_for_player" && row.file_key ? await cvPdfRef(row.file_key) : undefined;
  // Issue #163: the file's ID of an own CV the player may still delete, which the delete request sends back.
  const fileId = cvDeletable({ status: row.status, source: row.source }) ? cvFileIdOf(row.file_key) : undefined;
  const removed = isRemovedCv(row);
  return { status: row.status, source: row.source, note: latest?.note ?? null, hasFile: Boolean(row.file_key), contactId, reviewUrl: row.review_url, ...(version ? { version } : {}), ...(portal ? { portalFlow: true } : {}), ...(ref ? { pdfRef: ref } : {}), ...(fileId ? { fileId } : {}), ...(revisionBy ? { revisionBy } : {}), ...(removed ? { removed } : {}) };
}

/** The same for the player's own pages and score (issue #727): a removed CV is none, so a player who registers again is asked for theirs. */
export const ownCvSummary = async (database: D1Database, contactId: string) => {
  const cv = await cvSummary(database, contactId);
  return cv?.removed ? null : cv;
};

/** The CV form's address for this environment, or "" when unset or not allowed. Never throws: a setting that cannot be read counts as unset. */
export async function cvFormUrl(): Promise<string> {
  try { return cvFormAddress(await envValue("CV_FORM_URL"), await appEnvironment()); } catch { return ""; }
}

/**
 * `guard` adds a SQL condition (with its values) to both the event and the update, for example the PDF's key or the answers' submission (issue #164).
 * `after` are statements run in the same batch after the move; each must be conditional on the move having happened.
 */
type Move = { contactId: string; actorId: string; from: CvStatus; to: CvStoredStatus; note?: string | null; heightCheck?: string | null; at?: string; fields?: Partial<Pick<CvRow, "source" | "file_key" | "file_name" | "review_url" | "approved_at">>; create?: { accountId: string; name: string; source: CvSource }; guard?: { sql: string; values: unknown[] }; after?: (at: string) => D1PreparedStatement[] };

/**
 * One move, or false when the status was no longer `from`. The first move makes the row, so the event's condition is then "no row yet".
 * Issue #727: false too on a removed CV, or when the account a first move is for was anonymised, both read inside the batch. A first move of another account clears the removed CV before it.
 */
async function applyMove(database: D1Database, move: Move): Promise<boolean> {
  const { contactId, actorId, from, to, fields = {} } = move, at = move.at ?? new Date().toISOString();
  const event = "INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,height_check,created_at) SELECT ?,?,?,?,?,?,?";
  const values = [contactId, actorId, from, to, move.note ?? null, move.heightCheck ?? null, at];
  const guard = move.guard ? ` AND ${move.guard.sql}` : "", guardValues = move.guard?.values ?? [];
  const clean = from === "not_started" ? startCleanStatements(database, contactId, move.create!.accountId) : [], open = `NOT ${removedCvSql("player_cvs")}`;
  const results = await database.batch([...clean, ...(from === "not_started"
    ? [
      database.prepare(`${event} WHERE NOT EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ?) AND ${accountKeptSql("?")}`).bind(...values, contactId, move.create!.accountId),
      database.prepare(`INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,approved_at,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${accountKeptSql("?")} ON CONFLICT(contact_id) DO NOTHING`)
        .bind(contactId, move.create!.accountId, move.create!.name, move.create!.source, to, fields.file_key ?? null, fields.file_name ?? null, fields.approved_at ?? null, at, at, move.create!.accountId),
    ]
    : [
      database.prepare(`${event} WHERE EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ? AND status = ? AND ${open}${guard})`).bind(...values, contactId, from, ...guardValues),
      database.prepare(`UPDATE player_cvs SET status = ?, updated_at = ?${Object.keys(fields).map(name => `, ${name} = ?`).join("")} WHERE contact_id = ? AND status = ? AND ${open}${guard}`)
        .bind(to, at, ...Object.values(fields).map(value => value ?? null), contactId, from, ...guardValues),
    ]), ...(move.after?.(at) ?? [])]);
  return results[clean.length + 1].meta.changes === 1;
}

/** The signed-in player's contact for a CV action: the work gate, then `resolveOwnContact`; 403 otherwise. */
export async function ownContact(config: GhlConfig, database: D1Database, account: OwnAccount) {
  // Issue #176: a new-flow player's CV opens only when the first funds are confirmed and the invoice details are in.
  if (!(await workOpenFor(database, account.id))) throw new CvError(WORK_LOCKED_MESSAGE, 403);
  const own = await resolveOwnContact(config, database, account);
  if (own.status !== "ready") throw new CvError(NOT_READY, 403);
  return own;
}

/** The player's file for GET /api/player/cv/file: null means 404. */
export async function ownCvFile(config: GhlConfig, database: D1Database, account: OwnAccount) {
  const own = await ownContact(config, database, account);
  return readCv(database, own.contactId);
}

/** The player's status now, and the table's row for the action they asked for. Refuses before anything is stored. */
async function playerStart(config: GhlConfig, database: D1Database, account: OwnAccount, action: CvAction) {
  const own = await ownContact(config, database, account), row = await readOpenCv(database, own.contactId), from: CvStatus = row?.status ?? "not_started";
  const rule = cvRule("player", from, action, cvFlow(await portalFlow(database, own.contactId)));
  if (!rule?.to) throw new CvError(STALE, 409);
  return { own, from, row, rule, to: rule.to, create: { accountId: account.id, name: own.player.name } };
}

/**
 * The player chose Create CV with us. `form_sent` means the portal form is open to them (issue #164): the same batch makes their answers row, prefilled from the GHL contact,
 * as a portal CV (`portal_flow = 1`). `CV_FORM_URL` is no longer needed. An earlier failed upload is no longer served: the admin will upload the made CV.
 */
export async function chooseCvForm(config: GhlConfig, database: D1Database, account: OwnAccount): Promise<{ status: CvStoredStatus }> {
  const { own, from, create, to } = await playerStart(config, database, account, "start_form");
  // Issue #334: the same prefill as the form's first load (`cvPrefillFor`), so the two paths cannot differ.
  const answers = JSON.stringify((await cvPrefillFor(database, own, account)).answers);
  const moved = await applyMove(database, {
    contactId: own.contactId, actorId: actorIdOf(account), from, to, fields: { source: "generated", file_key: null, file_name: null }, create: { ...create, source: "generated" },
    after: at => [database.prepare("INSERT OR REPLACE INTO player_cv_answers(contact_id,answers,revision,portal_flow,updated_at) SELECT ?,?,0,1,? WHERE EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ? AND status = 'form_sent' AND updated_at = ?)")
      .bind(own.contactId, answers, at, own.contactId, at)],
  });
  if (!moved) throw new CvError(STALE, 409);
  return { status: to };
}

/** Stores the file, then writes D1; if D1 refuses or fails the file is removed again, as receipts do. */
async function storeThenMove(database: D1Database, files: R2Bucket | undefined, contactId: string, file: File, move: (fields: { file_key: string; file_name: string }) => Promise<boolean>) {
  const checked = await checkCvFile(file);
  if (!checked.ok) throw new CvError(checked.message, checked.status);
  if (!files) { console.error(JSON.stringify({ event: "cv_storage_unconfigured" })); throw new CvError("CVs cannot be uploaded right now. Try again later.", 503); }
  const key = newCvKey(contactId);
  await storeCvFile(files, key, file);
  let moved = false;
  try { moved = await move({ file_key: key, file_name: cleanFileName(file.name) }); }
  finally { if (!moved) await files.delete(key).catch(() => console.error(JSON.stringify({ event: "cv_file_cleanup_failed" }))); }
  if (!moved) throw new CvError(STALE, 409);
}

/** Issue #182: "Upload my own CV" is removed. No player CV files are accepted. */
export async function uploadOwnCv(): Promise<{ status: CvStoredStatus }> {
  throw new CvError(CV_OWN_UPLOAD_REMOVED, 410);
}

/** Plan 0113: called once after a move to `approved` succeeded, with the contact and the new approval version, to start the partner copy (`getRedactedCv` in `ctx.waitUntil`). */
export type AfterApprove = (contactId: string, version: number) => void;
async function approved(database: D1Database, contactId: string, afterApprove?: AfterApprove) {
  if (!afterApprove) return;
  try { afterApprove(contactId, (await database.prepare(`SELECT ${cvVersionSql("?")} AS version`).bind(contactId).first<{ version: number }>())?.version ?? 1); } catch { console.error(JSON.stringify({ event: "cv_redact_trigger_failed" })); }
}

/** The player approves the PDF, or asks for a change with a note. */
export async function decideCv(config: GhlConfig, database: D1Database, account: OwnAccount, mail: () => Promise<CvMailDeps>, body: unknown, afterApprove?: AfterApprove): Promise<{ status: CvStoredStatus }> {
  const input = cvDecisionSchema.safeParse(body);
  if (!input.success) throw new CvError(input.error.issues[0]?.path[0] === "note" ? input.error.issues[0].message : "Choose approve, or ask for a change with a note.", 400);
  const at = new Date().toISOString();
  const { own, from, row, rule, to } = await playerStart(config, database, account, input.data.action === "approve" ? "approve" : "ask_change");
  // Issue #366: no CV is approved before the funds are confirmed, by the player either.
  if (to === "approved" && await waitingForFunds(database, own.contactId)) throw new CvError(CV_PLAYER_WAITING_FOR_FUNDS, 409);
  // Issue #164: the decision is on the PDF the player was shown; a replaced PDF since then is a 409, here and again inside the batch.
  if (!row?.file_key || await cvPdfRef(row.file_key) !== input.data.pdfRef) throw new CvError(STALE, 409);
  // Issue #269: a change request tells the admins in-app, in the move's batch and only if the move happened.
  const notices = rule.adminNotice ? await cvAdminNotices(database, { kind: rule.adminNotice, eventKey: cvEventKey(own.contactId, from, to, at), contactId: own.contactId, player: row.player_name, at, when: cvMoved(own.contactId, to, at) }) : [];
  const moved = await applyMove(database, { contactId: own.contactId, actorId: actorIdOf(account), from, to, at, note: input.data.action === "revise" ? input.data.note : null, fields: to === "approved" ? { approved_at: at } : {}, guard: { sql: "file_key = ?", values: [row.file_key] }, after: () => notices });
  if (!moved) throw new CvError(STALE, 409);
  // Email 20 follows the player's own approval too (it follows the table's row); it keeps the funds check and the "fully paid" line.
  await afterMove(database, mail, rule, { contactId: own.contactId, at }, afterApprove);
  return { status: to };
}

/**
 * Issue #488: an existing player's approved CV, stored as given (imported from the GHL "Approved CV Link", or attached by staff). One move from "no row" to `approved`, in one
 * batch with its event (`note`), so a second import or a race creates nothing twice: false when a CV row already exists. No notice, no email, no GHL write. The PDF is already
 * stored under `fileKey`; the caller removes it when this answers false.
 */
export async function createApprovedCv(database: D1Database, input: { contactId: string; accountId: string; name: string; actorId: string; fileKey: string; fileName: string; note: string; at?: string }): Promise<boolean> {
  const at = input.at ?? new Date().toISOString();
  return applyMove(database, {
    contactId: input.contactId, actorId: input.actorId, from: "not_started", to: "approved", at, note: input.note,
    fields: { file_key: input.fileKey, file_name: input.fileName, approved_at: at }, create: { accountId: input.accountId, name: input.name, source: "own" },
  });
}

/** Issue #488: starts the partner copy of an attached CV, as an admin's approval does (plan 0113). Never throws. */
export const afterAttach = (database: D1Database, contactId: string, afterApprove?: AfterApprove) => approved(database, contactId, afterApprove);

/** Issue #366: the refusals of a CV approval before the funds are confirmed. */
export const CV_WAITING_FOR_FUNDS = `${WAITING_FOR_FUNDS}: the CV can be approved once the player's payment is confirmed.`;
export const CV_PLAYER_WAITING_FOR_FUNDS = "Your CV can be approved once we confirm your payment.";

/** The queue, newest change first. The page applies the default view's rule (`cvNeedsAdmin`). */
/** Held new-flow players (before the proof and the invoice details, issue #366) are left out (plan 0108, item 18: `notHeldSql`). */
export async function listCvQueue(database: D1Database): Promise<CvQueueRow[]> {
  // Issue #490: `update_requested`, a live player's open CV update request.
  const { results } = await database.prepare(`SELECT contact_id, player_name, source, status, file_key, review_url, updated_at, coalesce((SELECT portal_flow FROM player_cv_answers x WHERE x.contact_id = player_cvs.contact_id), 0) AS portal_flow,
      EXISTS (SELECT 1 FROM player_cv_update_requests r WHERE r.contact_id = player_cvs.contact_id AND r.status = 'open') AS update_requested
      FROM player_cvs WHERE ${notHeldSql("player_cvs.contact_id")} ORDER BY updated_at DESC, contact_id`).all<Pick<CvRow, "contact_id" | "player_name" | "source" | "status" | "file_key" | "review_url" | "updated_at"> & { portal_flow: number; update_requested?: number }>();
  return results.map(row => ({ contactId: row.contact_id, playerName: row.player_name, source: row.source, status: row.status, hasFile: Boolean(row.file_key), reviewUrl: row.review_url, updatedAt: row.updated_at, ...(row.portal_flow === 1 ? { portalFlow: true } : {}), ...(row.update_requested === 1 ? { updateRequested: true } : {}) }));
}

/** True when an own CV with a file has no events at all (older records): the history then shows one derived "First upload" entry at `created_at`. Read only, nothing is written (plan 0087, decision 5). */
export const cvNeedsUploadEntry = (row: Pick<CvRow, "source" | "file_key">, eventCount: number) => row.source === "own" && Boolean(row.file_key) && eventCount === 0;

/** Staff reads of one CV: none while the player is held (new flow, before the proof and the invoice details; review round 5, item 2, issue #366), as the queue leaves them out. */
export async function readStaffCv(database: D1Database, contactId: string) {
  return await isHeld(database, contactId) ? null : readCv(database, contactId);
}

/** Issue #667: the GHL CV Link rows of this contact for the CV history (an approval's or the batch's switch, or a link not switched), newest first, with who acted. */
async function cvLinkHistory(database: D1Database, contactId: string): Promise<CvLinkHistoryEntry[]> {
  const { results } = await database.prepare(`SELECT e.id, e.action, e.metadata_json, e.created_at, a.name AS actor_name, a.role AS actor_role FROM audit_events e LEFT JOIN account a ON a.id = e.actor_user_id
      WHERE e.action IN (?, ?) AND json_valid(e.metadata_json) AND json_extract(e.metadata_json, '$.contactId') = ? ORDER BY e.created_at DESC, e.rowid DESC`).bind(CV_LINK_AUDIT_ACTION, CV_LINK_NOT_SWITCHED_ACTION, contactId)
    .all<{ id: string; action: string; metadata_json: string; created_at: string; actor_name: string | null; actor_role: string | null }>();
  return results.flatMap((row): CvLinkHistoryEntry[] => {
    const meta = JSON.parse(row.metadata_json) as Record<string, unknown>, base = { id: row.id, at: row.created_at, actorName: isGuardianRole(row.actor_role) ? guardianActorLabel(row.actor_name) : row.actor_name };
    if (row.action === CV_LINK_AUDIT_ACTION) return [{ ...base, kind: "switched" as const, from: String(meta.from ?? ""), to: String(meta.to ?? ""), batch: typeof meta.runId === "string" }];
    return meta.reason && Object.hasOwn(CV_LINK_AFTER_LABEL, String(meta.reason)) ? [{ ...base, kind: "not_switched" as const, reason: meta.reason as CvLinkAfterReason, trigger: meta.trigger === "partner_copy" ? "partner_copy" as const : "approval" as const }] : [];
  });
}

/** The admin's review page for one contact, or undefined with no record. */
export async function readCvReview(database: D1Database, contactId: string): Promise<CvReview | undefined> {
  const row = await readStaffCv(database, contactId);
  if (!row) return undefined;
  const { results } = await database.prepare(`SELECT e.rowid AS id, e.from_status, e.to_status, e.note, e.height_check, e.created_at, a.name AS actor_name, a.role AS actor_role
      FROM player_cv_events e LEFT JOIN account a ON a.id = e.actor_account_id WHERE e.contact_id = ? ORDER BY e.created_at DESC, e.rowid DESC`).bind(contactId)
    .all<{ id: number; from_status: CvStatus; to_status: CvStoredStatus; note: string | null; height_check: string | null; created_at: string; actor_name: string | null; actor_role: string | null }>();
  // Issue #605: a guardian's move is shown as "<Parent Name> (Guardian)".
  const history: CvReview["history"] = results.map(event => ({ id: String(event.id), from: event.from_status, to: event.to_status, note: event.note, actorName: isGuardianRole(event.actor_role) ? guardianActorLabel(event.actor_name) : event.actor_name, at: event.created_at, ...(event.height_check ? { heightCheck: event.height_check } : {}) }));
  // Issue #619: who uploaded a PDF to prefill the form (no status moves, so these are not `history` entries); a guardian reads "<Parent Name> (Guardian)".
  const uploads = await database.prepare(`SELECT e.id, e.created_at, a.name AS actor_name, a.role AS actor_role FROM audit_events e LEFT JOIN account a ON a.id = e.actor_user_id
      WHERE e.action = ? AND json_valid(e.metadata_json) AND json_extract(e.metadata_json, '$.contactId') = ? ORDER BY e.created_at DESC, e.rowid DESC`).bind(CV_PREFILL_UPLOADED, contactId)
    .all<{ id: string; created_at: string; actor_name: string | null; actor_role: string | null }>();
  const prefillUploads = uploads.results.map(upload => ({ id: upload.id, actorName: isGuardianRole(upload.actor_role) ? guardianActorLabel(upload.actor_name) : upload.actor_name, at: upload.created_at }));
  const cvLinks = await cvLinkHistory(database, contactId);
  if (cvNeedsUploadEntry(row, history.length)) history.push({ id: "first-upload", from: "not_started", to: "own_check", note: null, actorName: null, at: row.created_at, firstUpload: true });
  // Issue #164: the submitted copy only, never the live draft; the newest note is the player's latest change request.
  const answers = await database.prepare("SELECT submitted_answers, submission_id, portal_flow FROM player_cv_answers WHERE contact_id = ?").bind(contactId).first<{ submitted_answers: string | null; submission_id: string | null; portal_flow: number }>();
  const versions = await listCvVersions(database, contactId);
  // Issue #654: the newest change request: its note, and who asked (the player from Sent to Player, an admin from For Review).
  const request = results.find(event => event.to_status === "revision_requested"), latestNote = request?.note ?? null, revisionBy = request ? cvRevisionBy(request.from_status) : undefined;
  const submitted = answers?.submitted_answers ? readCvAnswers(answers.submitted_answers) : null;
  return {
    contactId, playerName: row.player_name, source: row.source, status: row.status, hasFile: Boolean(row.file_key), reviewUrl: row.review_url, updatedAt: row.updated_at, fileName: row.file_name, approvedAt: row.approved_at,
    history, ...(prefillUploads.length ? { prefillUploads } : {}), ...(cvLinks.length ? { cvLinks } : {}), answers: submitted, heightFlag: cvHeightFlag(submitted), submissionId: answers?.submission_id ?? null, latestNote, ...(revisionBy ? { revisionBy } : {}), versions, ...(answers?.portal_flow === 1 ? { portalFlow: true } : {}),
    ...(await waitingForFunds(database, contactId) ? { waitingForFunds: true } : {}),
    ...await openCvUpdateRequest(database, contactId).then(request => (request ? { updateRequest: request, updateRequested: true } : {}), () => ({})),
  };
}

/** What sending an email needs. The mailer is the one every email goes through, so the guard in `lib/mail-guard.ts` applies. */
export type CvMailDeps = { config: () => Promise<GhlConfig>; mailer: Mailer | undefined; environment: AppEnvironment; testRecipients: readonly string[]; baseUrl: string };

/** The player's address for a CV email: the contact's GHL address, or the approved registration's for a contact approved while GHL was read-only. */
async function cvPlayerAddress(database: D1Database, deps: CvMailDeps, contactId: string) {
  return isPortalOnly(contactId) ? (await portalProfile(database, contactId))?.player : await getPlayer(await deps.config(), contactId);
}

/**
 * Issue #337 (PR C), email 20: CV approved, after an approval at `approvedAt`: an admin's (Senior Developer decision 4) or, since issue #653, the player's own in Ready for player, in both
 * flows (the `mail: "cv_approved"` of those rows in the lifecycle table). Once per approval (the event is the contact and the approval
 * time), through the claim of server/mail-once.ts, whose guard re-checks at send time that this CV is still approved from this approval and that the player's funds are
 * confirmed (`waitingForFundsSql`, issue #366). The same address as the other CV emails. Never throws; answers how many were claimed.
 */
export async function cvApprovedMails(database: D1Database, deps: CvMailDeps, contactId: string, approvedAt: string): Promise<number> {
  try {
    const player = await cvPlayerAddress(database, deps, contactId);
    if (!player?.email) { console.error(JSON.stringify({ event: "cv_mail_no_address" })); return 0; }
    // Issue #598 (spec 4.7): a plan not fully paid gets the "fully paid" line.
    const notFullyPaid = await contactNotFullyPaid(database, contactId);
    return await sendOnce(database, { email: "20", event: `${contactId}:${approvedAt}`, targets: recipients([{ audience: "player", to: player.email }]), at: new Date().toISOString(),
      guard: { sql: `EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = ? AND c.status = 'approved' AND c.approved_at = ? AND NOT ${waitingForFundsSql("c.contact_id")})`, binds: [contactId, approvedAt] },
      deliver: target => deliverPlayerMail(database, { ...deps, zone: "UTC" }, cvApprovedMail({ to: target.to, baseUrl: deps.baseUrl, notFullyPaid }), "cv_approved") });
  } catch { console.error(JSON.stringify({ event: "cv_approved_mail_failed" })); return 0; }
}

/**
 * Issue #490: "Your CV was updated", after staff replaced an approved CV on the player's update request. Once per replacement (the event is the request), through the claim of
 * server/mail-once.ts, whose guard re-checks that the request was closed as done and the CV is still approved. The same address as the other CV emails. Never throws.
 */
export async function cvUpdatedMails(database: D1Database, deps: CvMailDeps, contactId: string, requestId: string): Promise<number> {
  try {
    const player = await cvPlayerAddress(database, deps, contactId);
    if (!player?.email) { console.error(JSON.stringify({ event: "cv_mail_no_address" })); return 0; }
    return await sendOnce(database, { email: "cv-updated", event: requestId, targets: recipients([{ audience: "player", to: player.email }]), at: new Date().toISOString(),
      guard: { sql: "EXISTS (SELECT 1 FROM player_cv_update_requests r JOIN player_cvs c ON c.contact_id = r.contact_id WHERE r.id = ? AND r.status = 'done' AND c.status = 'approved')", binds: [requestId] },
      deliver: target => deliverPlayerMail(database, { ...deps, zone: "UTC" }, cvUpdatedMail({ to: target.to, baseUrl: deps.baseUrl }), "cv_updated") });
  } catch { console.error(JSON.stringify({ event: "cv_updated_mail_failed" })); return 0; }
}

/** Emails the player at the contact's GHL address after an admin's move. Never throws and never undoes the move: the admin is told what happened. Logs event names only. */
async function emailPlayer(database: D1Database, deps: CvMailDeps, contactId: string, template: Extract<CvMailKind, "cv_ready" | "cv_failed">): Promise<CvMailResult> {
  const fail = (event: string, result: CvMailResult) => { console.error(JSON.stringify({ event })); return result; };
  const make = template === "cv_ready" ? cvReadyMail : cvFailedMail;
  // Issue #188: a CV email that is not sent is written to a new-flow player's evidence log (matched by address), so the admin's email alert shows it.
  const problem = (to: string | undefined, kind: "email_skipped" | "email_failed", reason?: "not_configured" | "mail_guard") => to ? logPlayerMailProblem(database, to, template, kind, reason) : Promise.resolve(0);
  let to: string | undefined;
  try {
    // A contact approved while GHL was read-only is not in GHL: its address is the approved registration's.
    const player = await cvPlayerAddress(database, deps, contactId);
    if (!player?.email) return !deps.mailer ? fail("cv_mail_unconfigured", "not_configured") : fail("cv_mail_no_address", "failed");
    to = player.email;
    if (!deps.mailer) { await problem(to, unconfiguredKind(deps.environment), "not_configured"); return fail("cv_mail_unconfigured", "not_configured"); }
    if (!mailAllowed(deps.environment, deps.testRecipients, player.email)) { await problem(to, "email_skipped", "mail_guard"); return fail("cv_mail_refused", "refused"); }
    const mail = make({ to: player.email, firstName: player.name.split(/\s+/)[0] ?? "", baseUrl: deps.baseUrl });
    await deps.mailer(mail);
    // A new-flow player's CV email goes to their evidence log (plan 0108, review item 11).
    await logPlayerMail(database, mail, template);
    return "sent";
  } catch (error) {
    if (error instanceof MailRefusedError) { await problem(to, "email_skipped", "mail_guard"); return fail("cv_mail_refused", "refused"); }
    await problem(to, "email_failed");
    return fail(!deps.mailer ? "cv_mail_unconfigured" : "cv_mail_failed", !deps.mailer ? "not_configured" : "failed");
  }
}

/** What the mail at the end of an event is for: the contact, the move's time (the approval it follows) and, for an update, the request it closed. */
export type CvMailEvent = { contactId: string; at: string; requestId?: string };
type CvMailSender = (database: D1Database, deps: CvMailDeps, event: CvMailEvent) => Promise<CvMailResult | undefined>;
/** Every email a row of the lifecycle table can name (`rule.mail`), and how it is sent: "CV ready" and "needs a change" answer the admin with what became of them; "approved" and "updated" go once per event. */
const CV_MAIL: Record<CvMailKind, CvMailSender> = {
  cv_ready: (database, deps, { contactId }) => emailPlayer(database, deps, contactId, "cv_ready"),
  cv_failed: (database, deps, { contactId }) => emailPlayer(database, deps, contactId, "cv_failed"),
  cv_approved: async (database, deps, { contactId, at }) => { await cvApprovedMails(database, deps, contactId, at); return undefined; },
  cv_updated: async (database, deps, { contactId, requestId }) => { if (requestId) await cvUpdatedMails(database, deps, contactId, requestId); return undefined; },
};

/** Sends the email a table row names, after its move landed. Never throws and never undoes the move; mail settings that cannot be read are logged by event name. */
export async function sendCvMail(database: D1Database, mail: () => Promise<CvMailDeps>, kind: "cv_ready" | "cv_failed", event: CvMailEvent): Promise<CvMailResult>;
export async function sendCvMail(database: D1Database, mail: () => Promise<CvMailDeps>, kind: CvMailKind, event: CvMailEvent): Promise<CvMailResult | undefined>;
export async function sendCvMail(database: D1Database, mail: () => Promise<CvMailDeps>, kind: CvMailKind, event: CvMailEvent): Promise<CvMailResult | undefined> {
  let deps: CvMailDeps;
  try { deps = await mail(); } catch { console.error(JSON.stringify({ event: "cv_mail_unconfigured" })); return "not_configured"; }
  return CV_MAIL[kind](database, deps, event);
}

/** After a move that landed: the partner copy of a CV that is (again) approved (plan 0113), then the email the row names. */
async function afterMove(database: D1Database, mail: () => Promise<CvMailDeps>, rule: CvRule, event: CvMailEvent, afterApprove?: AfterApprove) {
  if (rule.to === "approved" || rule.action === "replace") await approved(database, event.contactId, afterApprove);
  return rule.mail ? sendCvMail(database, mail, rule.mail, event) : undefined;
}

/** The action of each move the status route takes (`cvAdminMoveSchema`): the table's row for it names the notice and the email. */
const ADMIN_MOVE_ACTION: Record<"approved" | "own_failed" | "revision_requested" | "for_review", CvAction> = { approved: "approve", own_failed: "fail_check", revision_requested: "request_changes", for_review: "mark_for_review" };

async function adminRow(database: D1Database, contactId: string) {
  const row = await readStaffCv(database, contactId);
  if (!row) throw new CvError("CV not found.", 404);
  if (isRemovedCv(row)) throw new CvError(REMOVED, 409);
  return row;
}

/** Issue #360: the height flag of a contact's submitted CV answers, as the review page shows it. */
async function submittedHeightFlag(database: D1Database, contactId: string) {
  const row = await database.prepare("SELECT submitted_answers FROM player_cv_answers WHERE contact_id = ?").bind(contactId).first<{ submitted_answers: string | null }>();
  return cvHeightFlag(row?.submitted_answers ? readCvAnswers(row.submitted_answers) : null);
}

/** An admin's move that needs no file: approve the CV for accuracy, request changes, fail a legacy check with a note, or move a legacy GHL form to For Review. */
export async function moveCvAsAdmin(database: D1Database, mail: () => Promise<CvMailDeps>, contactId: string, actorId: string, body: unknown, afterApprove?: AfterApprove): Promise<{ status: CvStoredStatus; mail?: CvMailResult }> {
  const input = cvAdminMoveSchema.safeParse(body);
  if (!input.success) throw new CvError(input.error.issues[0]?.path[0] === "note" ? "Add a note for the player, up to 2,000 characters." : "Choose a move this page offers.", 400);
  const fields: Move["fields"] = {}, at = new Date().toISOString();
  if (input.data.to === "for_review") {
    const reviewUrl = cvReviewUrl(input.data.reviewUrl);
    if (reviewUrl === undefined) throw new CvError(CV_REVIEW_URL_MESSAGE, 400);
    if (reviewUrl) fields.review_url = reviewUrl;
  }
  if (input.data.to === "approved") fields.approved_at = at;
  const row = await adminRow(database, contactId), flow = cvFlow(await portalFlow(database, contactId)), action = ADMIN_MOVE_ACTION[input.data.to];
  const rule = cvRule("admin", row.status, action, flow);
  if (!rule) throw new CvError(action === "approve" && cvCan("admin", row.status, flow, "upload") ? CV_UPLOAD_FIRST : STALE, 409);
  if (input.data.to === "approved" && row.status === "for_review" && !row.file_key) throw new CvError("There is no CV PDF to approve yet.", 409);
  // Issue #366: the CV is seen from Proof uploaded, but approved only once the funds are confirmed. The disabled button is not the only guard.
  if (input.data.to === "approved" && await waitingForFunds(database, contactId)) throw new CvError(CV_WAITING_FOR_FUNDS, 409);
  const note = input.data.to === "own_failed" || input.data.to === "revision_requested" ? input.data.note : null;
  // Issue #360: a flagged height does not block approval, but the admin ticks that they checked it; the tick is kept on the approval event (who and when), staff only.
  const flag = input.data.to === "approved" ? await submittedHeightFlag(database, contactId) : null;
  if (flag && !(input.data.to === "approved" && input.data.heightChecked)) throw new CvError(HEIGHT_CHECK_REQUIRED, 400);
  // Issue #164: the manual For Review move is for a GHL form submission only; the table's flows say so and the guard keeps the batch to the flow it read.
  const guard = flowGuard(contactId, flow);
  // Issue #269: the player hears of a failed check, an approval or a change request in-app too, in the move's batch and only if the move happened.
  const kind = rule.playerNotice;
  const notice = kind ? [await cvPlayerNotice(database, { kind, eventKey: cvEventKey(contactId, row.status, input.data.to, at), accountId: row.player_account_id, at, when: cvMoved(contactId, input.data.to, at) })] : [];
  const moved = await applyMove(database, { contactId, actorId, from: row.status, to: input.data.to, at, note, heightCheck: flag ? heightCheckLine(flag) : null, fields, guard, after: () => notice });
  if (!moved) throw new CvError(STALE, 409);
  // Issue #337: email 20 goes once per approval and only if the CV is still approved when it is sent; the admin is told what became of the "needs a change" email.
  const sent = await afterMove(database, mail, rule, { contactId, at }, afterApprove);
  return rule.mail === "cv_failed" ? { status: input.data.to, mail: sent } : { status: input.data.to };
}

/**
 * The admin's PDF: stored, moved to `ready_for_player`, then the player is emailed. The table's `upload` row for this status and flow says whether it is allowed and which notice and email follow:
 * "ready" from For Review, "revised" from For Revision (issues #653, #654).
 * Issue #164: for a portal CV the page sends the submission it loaded; a player who sent new answers since then makes it a 409 with no send.
 * Issue #360 (moved here by #653, which removed the admin's approval of a portal CV): a flagged height needs the tick, which is kept on the move's event with who and when.
 */
export async function uploadCvAsAdmin(database: D1Database, files: R2Bucket | undefined, mail: () => Promise<CvMailDeps>, contactId: string, actorId: string, file: File, submissionId?: string | null, heightChecked = false): Promise<{ status: CvStoredStatus; mail: CvMailResult }> {
  const row = await adminRow(database, contactId), flow = cvFlow(await portalFlow(database, contactId));
  const rule = cvRule("admin", row.status, "upload", flow);
  if (!rule?.to) throw new CvError(STALE, 409);
  // Every `upload` row emails "CV ready" (tests/cv-lifecycle.test.ts); the table is the one place that says so.
  const template = rule.mail;
  if (template !== "cv_ready") throw new Error("The upload row of the CV lifecycle table names no CV ready email.");
  let guard: Move["guard"] = flowGuard(contactId, flow);
  if (flow === "portal") {
    const current = (await database.prepare("SELECT submission_id FROM player_cv_answers WHERE contact_id = ?").bind(contactId).first<{ submission_id: string | null }>())?.submission_id;
    if (!submissionId || submissionId !== current) throw new CvError(NEW_ANSWERS, 409);
    guard = { sql: "EXISTS (SELECT 1 FROM player_cv_answers WHERE contact_id = ? AND submission_id = ? AND portal_flow = 1)", values: [contactId, submissionId] };
  }
  const flag = flow === "portal" ? await submittedHeightFlag(database, contactId) : null;
  if (flag && !heightChecked) throw new CvError(HEIGHT_CHECK_REQUIRED_UPLOAD, 400);
  // Issue #269: the player hears in-app that the CV (or the revised CV) is ready, in the move's batch and only if the move happened.
  const at = new Date().toISOString(), to = rule.to;
  const notice = rule.playerNotice ? [await cvPlayerNotice(database, { kind: rule.playerNotice, eventKey: cvEventKey(contactId, row.status, to, at), accountId: row.player_account_id, at, when: cvMoved(contactId, to, at) })] : [];
  // The version row goes in the move's batch (issue #654 review): it exists exactly when the move happened, so the history never lacks the PDF the player is shown.
  await storeThenMove(database, files, contactId, file, fields => applyMove(database, { contactId, actorId, from: row.status, to, at, heightCheck: flag ? heightCheckLine(flag) : null, fields, guard,
    after: () => [adminUploadVersionStatement(database, contactId, fields, actorId, at), ...notice] }));
  return { status: to, mail: await sendCvMail(database, mail, template, { contactId, at }) };
}

/** Issue #490: the open CV update request of a contact, or null. */
export async function openCvUpdateRequest(database: D1Database, contactId: string): Promise<CvUpdateRequest | null> {
  const row = await database.prepare("SELECT id, note, created_at FROM player_cv_update_requests WHERE contact_id = ? AND status = 'open' ORDER BY created_at DESC LIMIT 1").bind(contactId)
    .first<{ id: string; note: string; created_at: string }>();
  return row ? { id: row.id, note: row.note, createdAt: row.created_at } : null;
}

/**
 * Issue #490: staff replace a live player's approved CV on their open update request. The new PDF is stored, then one batch: the CV's event (`approved` to `approved`, so the
 * status never changes and Download CV and Share card keep working), the new file on the CV, the old file kept in `player_cv_versions` (when no version row has it yet) and the
 * new one added, the request closed as done, and the player's bell notice. Every statement is conditional on the request still being open, so a double click or a decline in
 * between stores nothing (409). Then the partner copy starts for the new version and the player gets "Your CV was updated" through the mail guard.
 */
export async function replaceApprovedCv(database: D1Database, files: R2Bucket | undefined, mail: () => Promise<CvMailDeps>, contactId: string, actorId: string, file: File, afterApprove?: AfterApprove): Promise<{ status: "approved" }> {
  const row = await adminRow(database, contactId), rule = cvRule("admin", row.status, "replace", cvFlow(await portalFlow(database, contactId)));
  if (!rule) throw new CvError(CV_UPDATE_NOT_APPROVED, 409);
  const request = await openCvUpdateRequest(database, contactId);
  if (!request) throw new CvError(CV_UPDATE_NOT_OPEN, 409);
  const at = new Date().toISOString(), open = { sql: "EXISTS (SELECT 1 FROM player_cv_update_requests WHERE id = ? AND status = 'open')", values: [request.id] };
  const notice = rule.playerNotice ? [await cvPlayerNotice(database, { kind: rule.playerNotice, eventKey: `update|${request.id}`, accountId: row.player_account_id, at, href: "/player/profile", when: cvMoved(contactId, "approved", at) })] : [];
  await storeThenMove(database, files, contactId, file, fields => applyMove(database, {
    contactId, actorId, from: "approved", to: "approved", at, note: CV_REPLACED_NOTE, fields, guard: open,
    after: () => {
      const landed = "EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ? AND file_key = ? AND updated_at = ?)", done = [contactId, fields.file_key, at];
      const next = "(SELECT COALESCE(MAX(version_number), 0) + 1 FROM player_cv_versions WHERE contact_id = ?)";
      return [
        // The CV it replaces, kept for staff when no version row has it yet (an imported, attached or player-approved CV).
        ...(row.file_key ? [database.prepare(`INSERT INTO player_cv_versions (id, contact_id, version_number, file_key, file_name, highlight_video_url, trigger, created_by, created_at)
          SELECT ?, ?, ${next}, ?, ?, NULL, 'admin_upload', ?, ? WHERE ${landed} AND NOT EXISTS (SELECT 1 FROM player_cv_versions WHERE contact_id = ? AND file_key = ?)`)
          .bind(crypto.randomUUID(), contactId, contactId, row.file_key, row.file_name ?? "CV.pdf", actorId, row.approved_at ?? row.updated_at, ...done, contactId, row.file_key)] : []),
        adminUploadVersionStatement(database, contactId, fields, actorId, at),
        database.prepare(`UPDATE player_cv_update_requests SET status = 'done', closed_at = ?, closed_by = ? WHERE id = ? AND status = 'open' AND ${landed}`).bind(at, actorId, request.id, ...done),
        ...notice,
      ];
    },
  }));
  log("cv_update_replaced");
  await afterMove(database, mail, rule, { contactId, at, requestId: request.id }, afterApprove);
  return { status: "approved" };
}

/** Issue #490: staff decline the open update request with a note. The CV does not change; the player gets the note as a bell notice. 409 when no request is open. */
export async function declineCvUpdate(database: D1Database, contactId: string, actorId: string, body: unknown): Promise<{ status: "declined" }> {
  const input = cvUpdateDeclineSchema.safeParse(body);
  if (!input.success) throw new CvError(input.error.issues[0]?.message ?? "Add a note for the player.", 400);
  const row = await adminRow(database, contactId), request = await openCvUpdateRequest(database, contactId);
  if (!request) throw new CvError(CV_UPDATE_NOT_OPEN, 409);
  const at = new Date().toISOString();
  const notice = await cvPlayerNotice(database, { kind: "cv_update_declined", eventKey: `decline|${request.id}`, accountId: row.player_account_id, at, href: "/player/profile", body: input.data.note,
    when: { sql: "EXISTS (SELECT 1 FROM player_cv_update_requests WHERE id = ? AND status = 'declined' AND closed_at = ?)", values: [request.id, at] } });
  const [closed] = await database.batch([
    database.prepare(`UPDATE player_cv_update_requests SET status = 'declined', staff_note = ?, closed_at = ?, closed_by = ? WHERE id = ? AND status = 'open' AND EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = ? AND NOT ${removedCvSql("c")})`).bind(input.data.note, at, actorId, request.id, contactId),
    notice,
  ]);
  if (closed.meta.changes !== 1) throw new CvError(CV_UPDATE_NOT_OPEN, 409);
  log("cv_update_declined");
  return { status: "declined" };
}

const log = (event: string) => console.error(JSON.stringify({ event }));
