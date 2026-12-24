import { actorIdOf } from "@/lib/portal-context";
import { z } from "zod";
import { CV_PHOTO_ID, compactCvAnswers, cvDraftSchema, cvPhotoKey, cvSubmitErrors, isPublicPhotoKey, readCvAnswers } from "@/lib/cv-answers";
import { applicationNotes } from "@/lib/cv-prefill";
import type { CvNote, CvUnmapped } from "@/lib/cv-prefill";
import type { CvAnswers } from "@/lib/cv-answers";
import { cvFlow, cvFormStatuses, cvRule } from "@/lib/cv";
import type { CvStatus, CvStoredStatus } from "@/lib/cv";
import { footageType, headMatches } from "@/lib/video-files";
import { MAX_RECEIPT_BYTES } from "@/lib/receipt";
import { CvError, readCv, readOpenCv } from "./cv";
import { copyPublicPhoto, deletePublicPhotos, dropPublicPhoto } from "./cv-public-photo";
import { accountKeptSql, dropLateUpload, hasFormerOwner, isRemovedCv, removedCvSql, startCleanStatements } from "./cv-removed";
import type { GhlConfig } from "./ghl";
import { notHeldSql } from "./held-players";
import { readCapped } from "./onboarding";
import { resolveOwnContact } from "./own-contact";
import { cvPrefillFor } from "./cv-prefill";
import { workOpenFor } from "./invoice-details";
import { WORK_LOCKED_MESSAGE } from "@/lib/invoice";
import type { OwnAccount } from "./own-contact";

/*
 * Create CV with us (issue #164, plan 0112): the player's answers. The contact always comes from the session. The draft autosaves with a revision check; Send to team freezes the
 * answers at that revision as `submitted_answers` (what admins and the generator read) and moves the CV to For Review in one conditional batch. Nothing here writes to GHL.
 */
export type AnswersRow = { contact_id: string; answers: string; revision: number; submitted_answers: string | null; submitted_revision: number | null; submission_id: string | null; portal_flow: number; submitted_at: string | null; updated_at: string;
  /** Issue #695: the public copy of the form photo (`cv-photos/<uuid>.<ext>`), made at Send to team; null with none. Set by the server only. */ public_photo_key: string | null };
export const readAnswersRow = (database: D1Database, contactId: string) => database.prepare("SELECT * FROM player_cv_answers WHERE contact_id = ?").bind(contactId).first<AnswersRow>();

const STALE = "Your answers changed in another tab or device. Reload to see the latest.";
const CLOSED = "Your CV form is not open right now.";
/** Where the player may save, upload a photo and send, from the lifecycle table (`cvFormStatuses`, issue #653): no CV yet, or a status whose row lets the player start or send the form. */
const OPEN_STATUSES = cvFormStatuses();
/** Issue #727: a removed CV is not open; the save that starts a new one clears it first, in its batch. */
const OPEN_SQL = `(NOT EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = ?1) OR EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = ?1 AND c.status IN (${OPEN_STATUSES.map(status => `'${status}'`).join(", ")}) AND NOT ${removedCvSql("c")}))`;
export const isOpen = (status: CvStatus | undefined) => !status || status === "not_started" || OPEN_STATUSES.includes(status as CvStoredStatus);

export async function ownContactOf(config: GhlConfig, database: D1Database, account: OwnAccount) {
  // Issue #176: the CV form opens only when the first funds are confirmed and the invoice details are in.
  if (!(await workOpenFor(database, account.id))) throw new CvError(WORK_LOCKED_MESSAGE, 403);
  const own = await resolveOwnContact(config, database, account);
  if (own.status !== "ready") throw new CvError("Your CV cannot be changed here. Contact the FUTXPERFORM team.", 403);
  return own;
}

/** The player's CV and answers. Issue #727: a removed CV, and the answers row it left, are none: the player on this contact now starts a new one. */
export async function ownCvAndAnswers(database: D1Database, contactId: string) {
  const [cv, row] = await Promise.all([readCv(database, contactId), readAnswersRow(database, contactId)]);
  return cv && isRemovedCv(cv) ? { cv: null, row: null } : { cv, row };
}

export type OwnAnswers = {
  answers: CvAnswers; revision: number; editable: boolean;
  /** Issue #334: GHL positions or passports that did not map to the lists, only with a fresh prefill of an open form. */
  unmapped?: CvUnmapped;
  /** Issue #334: the pre-call CV PDF on the contact (its name and a short key, never its link), only with a fresh prefill of an open form. */
  intakeCv?: { fileName: string; key: string };
  /** Issue #455 PR 3: the answer paths a fresh prefill filled from GHL (club row, languages, achievements), labelled "from application" until edited. */
  filled?: string[];
  /** Issue #455 PR 3 (decision 10): "Your application said…" notes under About me, while the form is open. Read only: never in the answers, never saved, never on the PDF. */
  notes?: CvNote[];
};

/**
 * GET /api/player/cv/answers: a saved draft (revision 1 or more) as it is, never changed. With no row, or the row Create CV with us made (revision 0), the prefill
 * (issue #334: the onboarding record, then the GHL contact). `unmapped` and `intakeCv` come only while the form is open. No PDF is fetched here.
 */
export async function loadOwnAnswers(config: GhlConfig, database: D1Database, account: OwnAccount): Promise<OwnAnswers> {
  const own = await ownContactOf(config, database, account), { cv, row } = await ownCvAndAnswers(database, own.contactId);
  const editable = isOpen(cv?.status);
  const notes = editable && !(await hasFormerOwner(database, own.contactId)) ? applicationNotes(own.contact, own.fields) : [], withNotes = notes.length ? { notes } : {};
  if (row && (row.revision > 0 || !editable)) return { answers: readCvAnswers(row.answers), revision: row.revision, editable, ...withNotes };
  const prefill = await cvPrefillFor(database, own, account);
  if (!editable) return { answers: prefill.answers, revision: row?.revision ?? 0, editable };
  const unmapped = Object.values(prefill.unmapped).some(list => list?.length) ? { unmapped: prefill.unmapped } : {};
  return { answers: prefill.answers, revision: row?.revision ?? 0, editable, ...unmapped, ...(prefill.filled.length ? { filled: prefill.filled } : {}), ...withNotes, ...(prefill.intakeCv ? { intakeCv: { fileName: prefill.intakeCv.fileName, key: prefill.intakeCv.key } } : {}) };
}

/** True when the photo is the player's own upload and is still in the bucket. Any other id (another player's, or made up) is false. */
async function ownPhoto(files: Pick<R2Bucket, "head"> | undefined, contactId: string, id: string | null) {
  if (!id) return true;
  if (!CV_PHOTO_ID.test(id) || !files) return false;
  return Boolean(await files.head(cvPhotoKey(contactId, id)).catch(() => null));
}

const saveSchema = z.object({ answers: cvDraftSchema, revision: z.number().int().min(0) }).strict();

/**
 * PUT /api/player/cv/answers: saves the draft only when the stored revision is the one the client had (else 409, and the client reloads) and only while the form is open.
 * Issue #727: every write also needs an account that was not anonymised, read inside the write, so a save that was authorised before the anonymise cannot bring its data back (409).
 * A pre-release `form_sent` player with no row gets one here with `portal_flow = 0`; their first successful submit makes it a portal CV.
 */
export async function saveOwnAnswers(config: GhlConfig, database: D1Database, files: (Pick<R2Bucket, "head"> & Partial<Pick<R2Bucket, "delete">>) | undefined, account: OwnAccount, body: unknown): Promise<{ revision: number }> {
  const input = saveSchema.safeParse(body);
  if (!input.success) throw Response.json({ error: "Some answers are not valid. Check the highlighted fields.", errors: Object.fromEntries(input.error.issues.map(issue => [issue.path.slice(1).join("."), issue.message])) }, { status: 400, headers: { "cache-control": "no-store" } });
  const own = await ownContactOf(config, database, account), { answers, revision } = input.data;
  if (!(await ownPhoto(files, own.contactId, answers.photoFileId))) throw new CvError("That photo is not one of your uploads. Upload it again.", 400);
  const at = new Date().toISOString(), json = JSON.stringify(answers);
  // Issue #182: a not_started or own_failed player starts directly on the FXP CV form; first save opens the CV row as form_sent/generated.
  const existingCv = await readOpenCv(database, own.contactId), kept = accountKeptSql("?");
  if (!existingCv && revision === 0) {
    const batch = await database.batch([
      ...startCleanStatements(database, own.contactId, account.id),
      database.prepare(`INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) SELECT ?,?,'not_started','form_sent',NULL,? WHERE NOT EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ?) AND ${kept}`).bind(own.contactId, actorIdOf(account), at, own.contactId, account.id),
      database.prepare(`INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) SELECT ?,?,?,'generated','form_sent',NULL,NULL,?,? WHERE ${kept} ON CONFLICT(contact_id) DO NOTHING`).bind(own.contactId, account.id, own.player.name, at, at, account.id),
      database.prepare(`INSERT OR IGNORE INTO player_cv_answers(contact_id,answers,revision,portal_flow,updated_at) SELECT ?1,?2,1,1,?3 WHERE EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ?1 AND status = 'form_sent') AND NOT EXISTS (SELECT 1 FROM player_cv_answers WHERE contact_id = ?1) AND ${accountKeptSql("?4")}`).bind(own.contactId, json, at, account.id),
    ]);
    if (batch.at(-1)!.meta.changes === 1) return { revision: 1 };
  }
  if (existingCv?.status === "own_failed" && revision === 0) {
    const batch = await database.batch([
      database.prepare(`INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) SELECT ?,?,'own_failed','form_sent',NULL,? WHERE EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ? AND status = 'own_failed') AND ${kept}`).bind(own.contactId, actorIdOf(account), at, own.contactId, account.id),
      database.prepare(`UPDATE player_cvs SET status = 'form_sent', source = 'generated', file_key = NULL, file_name = NULL, updated_at = ? WHERE contact_id = ? AND status = 'own_failed' AND ${kept}`).bind(at, own.contactId, account.id),
      database.prepare(`INSERT OR REPLACE INTO player_cv_answers(contact_id,answers,revision,portal_flow,updated_at) SELECT ?1,?2,1,1,?3 WHERE EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ?1 AND status = 'form_sent') AND ${accountKeptSql("?4")}`).bind(own.contactId, json, at, account.id),
    ]);
    if (batch[1].meta.changes === 1) return { revision: 1 };
  }
  const result = revision === 0
    ? await database.prepare(`INSERT OR IGNORE INTO player_cv_answers(contact_id,answers,revision,portal_flow,updated_at) SELECT ?1,?2,1,0,?3 WHERE ${OPEN_SQL} AND NOT EXISTS (SELECT 1 FROM player_cv_answers WHERE contact_id = ?1) AND ${accountKeptSql("?4")}`).bind(own.contactId, json, at, account.id).run()
    : { meta: { changes: 0 } };
  if (result.meta.changes === 1) return { revision: 1 };
  const updated = await database.prepare(`UPDATE player_cv_answers SET answers = ?2, revision = revision + 1, updated_at = ?3 WHERE contact_id = ?1 AND revision = ?4 AND ${OPEN_SQL} AND ${accountKeptSql("?5")} RETURNING revision`).bind(own.contactId, json, at, revision, account.id).first<{ revision: number }>();
  if (updated) { await dropReplacedPublicPhoto(database, files, own.contactId, answers.photoFileId); return { revision: updated.revision }; }
  throw new CvError(isOpen((await readOpenCv(database, own.contactId))?.status) ? STALE : CLOSED, 409);
}

/**
 * Issue #695: a saved draft whose photo is not the one the public copy was made from (the player replaced or removed it) deletes the copy. Best effort after the save: a failure is logged and the
 * save stands, and the key stays on the row for the next save to retry.
 */
async function dropReplacedPublicPhoto(database: D1Database, files: Partial<Pick<R2Bucket, "delete">> | undefined, contactId: string, photoFileId: string | null) {
  try {
    const row = await database.prepare(`SELECT public_photo_key, CASE WHEN public_photo_key IS NOT NULL AND json_valid(submitted_answers) THEN json_extract(submitted_answers, '$.photoFileId') END AS submitted_photo
      FROM player_cv_answers WHERE contact_id = ?`).bind(contactId).first<{ public_photo_key: string | null; submitted_photo: string | null }>();
    if (!isPublicPhotoKey(row?.public_photo_key) || row.submitted_photo === photoFileId) return;
    await dropPublicPhoto(database, typeof files?.delete === "function" ? files as Pick<R2Bucket, "delete"> : undefined, contactId);
  } catch { console.error(JSON.stringify({ event: "cv_public_photo_replace_failed" })); }
}

/**
 * The admins' "CV answers sent" notifications as one `INSERT OR IGNORE ... SELECT`: one row per active admin for each matching CV that is in For Review, has a submission and is visible in
 * CV Review (not held before Funds received). It reads everything in SQL, so it runs inside the submit batch and inside the Funds received batch, in either order, and the unique index on
 * `(account_id, cv_submission_id)` makes each submission notify each admin once. `where` narrows the CVs (with `?2...` values); `?1` is the time.
 */
export function cvSubmittedNoticeSql(where: string) {
  return `INSERT OR IGNORE INTO notifications (id, account_id, kind, title, body, href, created_at, cv_submission_id)
    SELECT lower(hex(randomblob(16))), a.id, 'cv_submitted', 'CV answers from ' || coalesce(nullif(c.player_name, ''), 'a player'), 'The answers are ready. Open the CV Generator from CV Review.', '/cv-review/' || c.contact_id, ?1, x.submission_id
    FROM player_cv_answers x JOIN player_cvs c ON c.contact_id = x.contact_id JOIN account a ON a.role = 'admin' AND a.status = 'active'
    WHERE (${where}) AND c.status = 'for_review' AND x.portal_flow = 1 AND x.submission_id IS NOT NULL AND NOT ${removedCvSql("c")} AND ${notHeldSql("c.contact_id")}`;
}

/** The notice statement for the Funds received batch of one registration: its account's and its contact's CVs. Runs after the status update, so the hold is already lifted. */
export const fundsReceivedCvNotice = (database: D1Database, submissionId: string, at: string) => database.prepare(cvSubmittedNoticeSql(
  "c.player_account_id = (SELECT player_account_id FROM onboarding_submissions WHERE id = ?2) OR c.contact_id = (SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?2)")).bind(at, submissionId);

/**
 * POST /api/player/cv/answers/submit `{ revision }`: checks the submit rules on the stored answers at that revision, freezes them, and moves the CV from a status where the table lets the
 * player send the form (`form_sent`) to `for_review` in one batch. The first statement is the claim: it writes a new `submission_id` only while the status and the revision are still the ones read; every later statement
 * checks that id, so a stale revision, an admin's legacy move first, or a double click changes nothing and answers 409.
 */
export async function submitOwnAnswers(config: GhlConfig, database: D1Database, files: (Pick<R2Bucket, "head"> & Partial<Pick<R2Bucket, "put" | "get" | "delete">>) | undefined, account: OwnAccount, body: unknown): Promise<{ status: CvStoredStatus; submissionId: string }> {
  const input = z.object({ revision: z.number().int().min(1) }).strict().safeParse(body);
  if (!input.success) throw new CvError("Save your answers first.", 400);
  const own = await ownContactOf(config, database, account), { cv, row } = await ownCvAndAnswers(database, own.contactId);
  const from = cv?.status, rule = from ? cvRule("player", from, "send_to_team", cvFlow(row?.portal_flow === 1)) : undefined;
  // The table's row for this status and flow says where the answers go; no row, no send.
  if (!row || !from || !rule?.to) throw new CvError(CLOSED, 409);
  const to = rule.to;
  if (row.revision !== input.data.revision) throw new CvError(STALE, 409);
  const answers = readCvAnswers(row.answers), errors = cvSubmitErrors(answers);
  if (!errors.photoFileId && !(await ownPhoto(files, own.contactId, answers.photoFileId))) errors.photoFileId = "Your photo could not be found. Upload it again.";
  if (Object.keys(errors).length) throw Response.json({ error: "Some required answers are missing. Check the highlighted fields.", errors }, { status: 400, headers: { "cache-control": "no-store" } });
  const compacted = compactCvAnswers(answers);
  // Issue #695: the form photo gets a public copy for the CV Generator link. It is made before the claim so the claim stores its key with the submission; a lost race removes it again.
  const bucket = files && typeof files.put === "function" && typeof files.get === "function" ? files as Pick<R2Bucket, "get" | "put"> : undefined;
  const publicKey = await copyPublicPhoto(bucket, own.contactId, compacted.photoFileId), remover = files && typeof files.delete === "function" ? files as Pick<R2Bucket, "delete"> : undefined;
  const at = new Date().toISOString(), submissionId = crypto.randomUUID(), claimed = "EXISTS (SELECT 1 FROM player_cv_answers WHERE contact_id = ? AND submission_id = ?)";
  const results = await database.batch([
    database.prepare(`UPDATE player_cv_answers SET submitted_answers = ?, submitted_revision = revision, submission_id = ?, portal_flow = 1, submitted_at = ?, public_photo_key = ?, updated_at = ? WHERE contact_id = ? AND revision = ? AND EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ? AND status = ?) AND ${accountKeptSql("?")}`)
      .bind(JSON.stringify(compacted), submissionId, at, publicKey, at, own.contactId, input.data.revision, own.contactId, from, account.id),
    database.prepare(`INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) SELECT ?,?,?,?,NULL,? WHERE ${claimed} AND EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ? AND status = ?)`)
      .bind(own.contactId, actorIdOf(account), from, to, at, own.contactId, submissionId, own.contactId, from),
    database.prepare(`UPDATE player_cvs SET status = ?, source = 'generated', updated_at = ? WHERE contact_id = ? AND status = ? AND ${claimed}`).bind(to, at, own.contactId, from, own.contactId, submissionId),
    database.prepare(cvSubmittedNoticeSql("x.contact_id = ?2 AND x.submission_id = ?3")).bind(at, own.contactId, submissionId),
  ]);
  if (results[0].meta.changes !== 1) { await deletePublicPhotos(remover, [publicKey]); throw new CvError(STALE, 409); }
  // A copy from an earlier submission is replaced by this one's (or by none, when this submission has no photo copy).
  if (row.public_photo_key !== publicKey) await deletePublicPhotos(remover, [row.public_photo_key]);
  return { status: to, submissionId };
}

export const CV_PHOTO_MESSAGES = {
  type: "Choose a JPG, PNG or WebP photo.", content: "This file's content does not match its type. Choose a valid photo.", empty: "Choose a photo that is not empty.",
  tooLarge: "Choose a photo up to 10 MB.", length: "The request needs a length.", unavailable: "Photos cannot be uploaded right now. Try again later.",
} as const;

/**
 * POST /api/player/cv/photo: one JPG, PNG or WebP up to 10 MB as the raw body (`content-type` is its type), only while the form is open. Stored at
 * `cvs/<contact>/answers-photo-<id>`; answers `{ id }`. The answers link it on the next save.
 */
export async function storeOwnCvPhoto(config: GhlConfig, database: D1Database, files: R2Bucket | undefined, account: OwnAccount, request: Request): Promise<{ id: string }> {
  const type = footageType(request.headers.get("content-type") ?? "");
  if (!type || type.kind !== "photo") throw new CvError(CV_PHOTO_MESSAGES.type, 415);
  const length = Number(request.headers.get("content-length") ?? NaN);
  if (!request.headers.get("content-length") || !Number.isInteger(length) || length < 0) throw new CvError(CV_PHOTO_MESSAGES.length, 411);
  if (length > MAX_RECEIPT_BYTES) throw new CvError(CV_PHOTO_MESSAGES.tooLarge, 413);
  if (length === 0) throw new CvError(CV_PHOTO_MESSAGES.empty, 400);
  const own = await ownContactOf(config, database, account);
  if (!isOpen((await readOpenCv(database, own.contactId))?.status)) throw new CvError(CLOSED, 409);
  const bytes = await readCapped(request, MAX_RECEIPT_BYTES);
  if (!bytes) throw new CvError(CV_PHOTO_MESSAGES.tooLarge, 413);
  if (!bytes.byteLength) throw new CvError(CV_PHOTO_MESSAGES.empty, 400);
  if (!headMatches(type, bytes.subarray(0, 16))) throw new CvError(CV_PHOTO_MESSAGES.content, 415);
  if (!files) { console.error(JSON.stringify({ event: "cv_photo_storage_unconfigured" })); throw new CvError(CV_PHOTO_MESSAGES.unavailable, 503); }
  const id = `${crypto.randomUUID().replaceAll("-", "")}.${type.ext}`;
  await files.put(cvPhotoKey(own.contactId, id), bytes, { httpMetadata: { contentType: type.mime } });
  if (await dropLateUpload(database, files, account.id, cvPhotoKey(own.contactId, id))) throw new CvError(CLOSED, 409);
  return { id };
}

/** The key of the player's own photo for the preview, or undefined for an id of the wrong shape. Another player's id resolves to a key in this player's folder, which does not exist. */
export async function ownCvPhotoKey(config: GhlConfig, database: D1Database, account: OwnAccount, id: string) {
  if (!CV_PHOTO_ID.test(id)) return undefined;
  return cvPhotoKey((await ownContactOf(config, database, account)).contactId, id);
}

const PHOTO_HEADERS = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow, noarchive", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; img-src 'self'; frame-ancestors 'self'" } as const;
export const cvPhotoNotFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "private, no-store", "x-robots-tag": "noindex", "content-type": "text/plain; charset=utf-8" } });

/** Serves the player's own CV photo with its stored image type, for the form's preview. */
export async function serveCvPhoto(files: Pick<R2Bucket, "get"> | undefined, key: string | undefined): Promise<Response> {
  if (!files || !key) return cvPhotoNotFound();
  let object: R2ObjectBody | null;
  try { object = await files.get(key); } catch { console.error(JSON.stringify({ event: "cv_photo_read_failed" })); return cvPhotoNotFound(); }
  if (!object) return cvPhotoNotFound();
  const type = footageType(object.httpMetadata?.contentType ?? "");
  if (!type || type.kind !== "photo") { await object.body.cancel().catch(() => undefined); return cvPhotoNotFound(); }
  return new Response(object.body, { headers: { ...PHOTO_HEADERS, "content-type": type.mime, "content-length": String(object.size), "content-disposition": "inline" } });
}

/** The submitted photo's key for a contact (the public share card). */
export async function submittedPhotoKey(database: D1Database, contactId: string) {
  const row = await readAnswersRow(database, contactId), id = row?.submitted_answers ? readCvAnswers(row.submitted_answers).photoFileId : null;
  return id ? cvPhotoKey(contactId, id) : undefined;
}
