import { CV_FORM_UNSET_MESSAGE, CV_REVIEW_URL_MESSAGE, canMoveCv, checkCvFile, cvAdminMoveSchema, cvDecisionSchema, cvFormAddress, cvReviewUrl } from "@/lib/cv";
import type { CvMailResult, CvQueueRow, CvReview, CvSource, CvStatus, CvStoredStatus, PlayerCv } from "@/lib/cv";
import { cvFailedMail, cvReadyMail } from "@/lib/cv-mail";
import { MailRefusedError, mailAllowed } from "@/lib/mail-guard";
import { cleanFileName } from "@/lib/receipt";
import type { AppEnvironment } from "@/lib/version";
import type { Mailer } from "./approval-notice";
import { newCvKey, storeCvFile } from "./cv-files";
import { appEnvironment } from "./environment";
import { getPlayer } from "./ghl";
import type { GhlConfig } from "./ghl";
import { isHeld, notHeldSql } from "./held-players";
import { isPortalOnly, portalProfile, resolveOwnContact } from "./own-contact";
import type { OwnAccount } from "./own-contact";
import { envValue } from "./runtime-env";
import { logPlayerMail } from "./player-mail-evidence";

/*
 * The CV workflow's reads and moves (plan 0075). Every move is one D1 batch: the event and the change, both conditional on the status the move started from, so a double click or a stale page changes nothing and gets a 409.
 * A player's contact always comes from the session through `resolveOwnContact`; no player function takes a contact ID. Nothing here writes to GHL: the only GHL calls are reads, of the player's own contact and of the address for the email.
 */
export class CvError extends Error { constructor(message: string, readonly status: number) { super(message); } }

export type CvRow = { contact_id: string; player_account_id: string; player_name: string; source: CvSource; status: CvStoredStatus; file_key: string | null; file_name: string | null; review_url: string | null; approved_at: string | null; created_at: string; updated_at: string };

const STALE = "This CV has already moved on. Reload the page to see where it stands.";
const NOT_READY = "Your CV cannot be changed here. Contact the FUTXPERFORM team.";

export const readCv = (database: D1Database, contactId: string) => database.prepare("SELECT * FROM player_cvs WHERE contact_id = ?").bind(contactId).first<CvRow>();

/** SQL for an approved CV's version (issue #87): the number of approvals, at least 1. `contact` is the SQL expression of the contact id. */
export const cvVersionSql = (contact: string) => `max(1, (SELECT COUNT(*) FROM player_cv_events ve WHERE ve.contact_id = ${contact} AND ve.to_status = 'approved'))`;

/** The approved CV for the public link, or null when there is none or the version is not the current one. */
export async function publicCv(database: D1Database, contactId: string, version: number) {
  const row = await database.prepare(`SELECT c.*, ${cvVersionSql("c.contact_id")} AS version FROM player_cvs c WHERE c.contact_id = ? AND c.status = 'approved'`).bind(contactId).first<CvRow & { version: number }>();
  return row && row.version === version ? row : null;
}

/** The CV part of Player Detail, or null with no record. The latest note is the newest note of any move. */
export async function cvSummary(database: D1Database, contactId: string): Promise<PlayerCv | null> {
  const row = await readCv(database, contactId);
  if (!row) return null;
  const latest = await database.prepare("SELECT note FROM player_cv_events WHERE contact_id = ? AND note IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(contactId).first<{ note: string }>();
  const version = row.status === "approved" ? (await database.prepare(`SELECT ${cvVersionSql("?")} AS version`).bind(contactId).first<{ version: number }>())?.version ?? 1 : undefined;
  return { status: row.status, source: row.source, note: latest?.note ?? null, hasFile: Boolean(row.file_key), contactId, reviewUrl: row.review_url, ...(version ? { version } : {}) };
}

/** The CV form's address for this environment, or "" when unset or not allowed. Never throws: a setting that cannot be read counts as unset. */
export async function cvFormUrl(): Promise<string> {
  try { return cvFormAddress(await envValue("CV_FORM_URL"), await appEnvironment()); } catch { return ""; }
}

type Move = { contactId: string; actorId: string; from: CvStatus; to: CvStoredStatus; note?: string | null; at?: string; fields?: Partial<Pick<CvRow, "source" | "file_key" | "file_name" | "review_url" | "approved_at">>; create?: { accountId: string; name: string; source: CvSource } };

/** One move, or false when the status was no longer `from`. The first move makes the row, so the event's condition is then "no row yet". */
async function applyMove(database: D1Database, move: Move): Promise<boolean> {
  const { contactId, actorId, from, to, fields = {} } = move, at = move.at ?? new Date().toISOString();
  const event = "INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) SELECT ?,?,?,?,?,?";
  const values = [contactId, actorId, from, to, move.note ?? null, at];
  const results = await database.batch(from === "not_started"
    ? [
      database.prepare(`${event} WHERE NOT EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ?)`).bind(...values, contactId),
      database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(contact_id) DO NOTHING")
        .bind(contactId, move.create!.accountId, move.create!.name, move.create!.source, to, fields.file_key ?? null, fields.file_name ?? null, at, at),
    ]
    : [
      database.prepare(`${event} WHERE EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ? AND status = ?)`).bind(...values, contactId, from),
      database.prepare(`UPDATE player_cvs SET status = ?, updated_at = ?${Object.keys(fields).map(name => `, ${name} = ?`).join("")} WHERE contact_id = ? AND status = ?`)
        .bind(to, at, ...Object.values(fields).map(value => value ?? null), contactId, from),
    ]);
  return results[1].meta.changes === 1;
}

async function ownContact(config: GhlConfig, database: D1Database, account: OwnAccount) {
  const own = await resolveOwnContact(config, database, account);
  if (own.status !== "ready") throw new CvError(NOT_READY, 403);
  return own;
}

/** The player's file for GET /api/player/cv/file: null means 404. */
export async function ownCvFile(config: GhlConfig, database: D1Database, account: OwnAccount) {
  const own = await ownContact(config, database, account);
  return readCv(database, own.contactId);
}

/** The player's status now, for a move they asked for. Refuses before anything is stored. */
async function playerStart(config: GhlConfig, database: D1Database, account: OwnAccount, to: CvStoredStatus) {
  const own = await ownContact(config, database, account), row = await readCv(database, own.contactId), from: CvStatus = row?.status ?? "not_started";
  if (!canMoveCv("player", from, to)) throw new CvError(STALE, 409);
  return { own, from, create: { accountId: account.id, name: own.player.name } };
}

/** The player chose the generator. `form_sent` means they have the form in the portal, not that it was filled. An earlier failed upload is no longer served: the admin will upload the made CV. */
export async function chooseCvForm(config: GhlConfig, database: D1Database, account: OwnAccount, formUrl: string): Promise<{ status: CvStoredStatus; formUrl: string }> {
  if (!formUrl) throw new CvError(CV_FORM_UNSET_MESSAGE, 503);
  const { own, from, create } = await playerStart(config, database, account, "form_sent");
  const moved = await applyMove(database, { contactId: own.contactId, actorId: account.id, from, to: "form_sent", fields: { source: "generated", file_key: null, file_name: null }, create: { ...create, source: "generated" } });
  if (!moved) throw new CvError(STALE, 409);
  return { status: "form_sent", formUrl };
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

export async function uploadOwnCv(config: GhlConfig, database: D1Database, files: R2Bucket | undefined, account: OwnAccount, file: File): Promise<{ status: CvStoredStatus }> {
  const { own, from, create } = await playerStart(config, database, account, "own_check");
  await storeThenMove(database, files, own.contactId, file, fields => applyMove(database, { contactId: own.contactId, actorId: account.id, from, to: "own_check", fields: { ...fields, source: "own", review_url: null }, create: { ...create, source: "own" } }));
  return { status: "own_check" };
}

/** The player approves the PDF, or asks for a change with a note. */
export async function decideCv(config: GhlConfig, database: D1Database, account: OwnAccount, body: unknown): Promise<{ status: CvStoredStatus }> {
  const input = cvDecisionSchema.safeParse(body);
  if (!input.success) throw new CvError(input.error.issues[0]?.path[0] === "note" ? input.error.issues[0].message : "Choose approve, or ask for a change with a note.", 400);
  const to = input.data.action === "approve" ? "approved" : "revision_requested", at = new Date().toISOString();
  const { own, from } = await playerStart(config, database, account, to);
  const moved = await applyMove(database, { contactId: own.contactId, actorId: account.id, from, to, at, note: input.data.action === "revise" ? input.data.note : null, fields: to === "approved" ? { approved_at: at } : {} });
  if (!moved) throw new CvError(STALE, 409);
  return { status: to };
}

/** The queue, newest change first. The page applies the default view's rule (`cvNeedsAdmin`). */
/** New-flow players before Funds received are left out (plan 0108, item 18: `notHeldSql`). */
export async function listCvQueue(database: D1Database): Promise<CvQueueRow[]> {
  const { results } = await database.prepare(`SELECT contact_id, player_name, source, status, file_key, review_url, updated_at FROM player_cvs WHERE ${notHeldSql("player_cvs.contact_id")} ORDER BY updated_at DESC, contact_id`).all<Pick<CvRow, "contact_id" | "player_name" | "source" | "status" | "file_key" | "review_url" | "updated_at">>();
  return results.map(row => ({ contactId: row.contact_id, playerName: row.player_name, source: row.source, status: row.status, hasFile: Boolean(row.file_key), reviewUrl: row.review_url, updatedAt: row.updated_at }));
}

/** True when an own CV with a file has no events at all (older records): the history then shows one derived "First upload" entry at `created_at`. Read only, nothing is written (plan 0087, decision 5). */
export const cvNeedsUploadEntry = (row: Pick<CvRow, "source" | "file_key">, eventCount: number) => row.source === "own" && Boolean(row.file_key) && eventCount === 0;

/** Staff reads of one CV: none while the player is held (new flow, before Funds received; review round 5, item 2), as the queue leaves them out. */
export async function readStaffCv(database: D1Database, contactId: string) {
  return await isHeld(database, contactId) ? null : readCv(database, contactId);
}

/** The admin's review page for one contact, or undefined with no record. */
export async function readCvReview(database: D1Database, contactId: string): Promise<CvReview | undefined> {
  const row = await readStaffCv(database, contactId);
  if (!row) return undefined;
  const { results } = await database.prepare(`SELECT e.rowid AS id, e.from_status, e.to_status, e.note, e.created_at, a.name AS actor_name
      FROM player_cv_events e LEFT JOIN account a ON a.id = e.actor_account_id WHERE e.contact_id = ? ORDER BY e.created_at DESC, e.rowid DESC`).bind(contactId)
    .all<{ id: number; from_status: CvStatus; to_status: CvStoredStatus; note: string | null; created_at: string; actor_name: string | null }>();
  const history: CvReview["history"] = results.map(event => ({ id: String(event.id), from: event.from_status, to: event.to_status, note: event.note, actorName: event.actor_name, at: event.created_at }));
  if (cvNeedsUploadEntry(row, history.length)) history.push({ id: "first-upload", from: "not_started", to: "own_check", note: null, actorName: null, at: row.created_at, firstUpload: true });
  return {
    contactId, playerName: row.player_name, source: row.source, status: row.status, hasFile: Boolean(row.file_key), reviewUrl: row.review_url, updatedAt: row.updated_at, fileName: row.file_name, approvedAt: row.approved_at,
    history,
  };
}

/** What sending an email needs. The mailer is the one every email goes through, so the guard in `lib/mail-guard.ts` applies. */
export type CvMailDeps = { config: () => Promise<GhlConfig>; mailer: Mailer | undefined; environment: AppEnvironment; testRecipients: readonly string[]; baseUrl: string };

/** Emails the player at the contact's GHL address after an admin's move. Never throws and never undoes the move: the admin is told what happened. Logs event names only. */
async function emailPlayer(database: D1Database, deps: CvMailDeps, contactId: string, make: typeof cvReadyMail): Promise<CvMailResult> {
  const fail = (event: string, result: CvMailResult) => { console.error(JSON.stringify({ event })); return result; };
  if (!deps.mailer) return fail("cv_mail_unconfigured", "not_configured");
  try {
    // A contact approved while GHL was read-only is not in GHL: its address is the approved registration's.
    const player = isPortalOnly(contactId) ? (await portalProfile(database, contactId))?.player : await getPlayer(await deps.config(), contactId);
    if (!player?.email) return fail("cv_mail_no_address", "failed");
    if (!mailAllowed(deps.environment, deps.testRecipients, player.email)) return fail("cv_mail_refused", "refused");
    const mail = make({ to: player.email, firstName: player.name.split(/\s+/)[0] ?? "", baseUrl: deps.baseUrl });
    await deps.mailer(mail);
    // A new-flow player's CV email goes to their evidence log (plan 0108, review item 11).
    await logPlayerMail(database, mail, make === cvReadyMail ? "cv_ready" : "cv_failed");
    return "sent";
  } catch (error) { return error instanceof MailRefusedError ? fail("cv_mail_refused", "refused") : fail("cv_mail_failed", "failed"); }
}

async function adminRow(database: D1Database, contactId: string) {
  const row = await readStaffCv(database, contactId);
  if (!row) throw new CvError("CV not found.", 404);
  return row;
}

/** An admin's move that needs no file: pass the check, fail it with a note, or move a filled form to For Review. Only a failed check emails the player. */
export async function moveCvAsAdmin(database: D1Database, mail: () => Promise<CvMailDeps>, contactId: string, actorId: string, body: unknown): Promise<{ status: CvStoredStatus; mail?: CvMailResult }> {
  const input = cvAdminMoveSchema.safeParse(body);
  if (!input.success) throw new CvError(input.error.issues[0]?.path[0] === "note" ? "Add a note for the player, up to 2,000 characters." : "Choose a move this page offers.", 400);
  const fields: Move["fields"] = {}, at = new Date().toISOString();
  if (input.data.to === "for_review") {
    const reviewUrl = cvReviewUrl(input.data.reviewUrl);
    if (reviewUrl === undefined) throw new CvError(CV_REVIEW_URL_MESSAGE, 400);
    if (reviewUrl) fields.review_url = reviewUrl;
  }
  if (input.data.to === "approved") fields.approved_at = at;
  const row = await adminRow(database, contactId);
  if (!canMoveCv("admin", row.status, input.data.to)) throw new CvError(STALE, 409);
  const moved = await applyMove(database, { contactId, actorId, from: row.status, to: input.data.to, at, note: input.data.to === "own_failed" ? input.data.note : null, fields });
  if (!moved) throw new CvError(STALE, 409);
  if (input.data.to !== "own_failed") return { status: input.data.to };
  return { status: input.data.to, mail: await emailPlayer(database, await mail(), contactId, cvFailedMail) };
}

/** The admin's PDF: stored, moved to `ready_for_player`, then the player is emailed. */
export async function uploadCvAsAdmin(database: D1Database, files: R2Bucket | undefined, mail: () => Promise<CvMailDeps>, contactId: string, actorId: string, file: File): Promise<{ status: CvStoredStatus; mail: CvMailResult }> {
  const row = await adminRow(database, contactId);
  if (!canMoveCv("admin", row.status, "ready_for_player")) throw new CvError(STALE, 409);
  await storeThenMove(database, files, contactId, file, fields => applyMove(database, { contactId, actorId, from: row.status, to: "ready_for_player", fields }));
  return { status: "ready_for_player", mail: await emailPlayer(database, await mail(), contactId, cvReadyMail) };
}
