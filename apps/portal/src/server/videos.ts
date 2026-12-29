import { guardianActorLabel, isGuardianRole } from "@/lib/portal-context";
import { cvReviewFile } from "@/lib/cv";
import { filmingGuideByContact } from "./filming-guide";
import { contactAnonymisedSql } from "./anonymised-contact";
import { cvVersionSql } from "./cv";
import { approvedByPlayerSql, approvedPdfSql } from "./cv-player-approval";
import { editKey, editTooLarge, footageIdOf, maxEditBytes } from "@/lib/video-files";
import type { EditKind } from "@/lib/video-files";
import { DELIVERABLE_ITEMS, PLAYER_DELIVERABLE_ITEMS, deliverableFileName, deliverableLabel, deliverablesOf, isPlayerItem, missingMessage } from "@/lib/video-deliverables";
import type { DeliverableItem } from "@/lib/video-deliverables";
import { CAPCUT_STATUSES, CLIPS_CAP, CLIPS_MAX, CV_NOT_APPROVED, CV_TEAM_APPROVED, ITEM_STATUSES, MAX_REVISIONS, NO_EDITORS, PLAYER_EDITABLE, VIDEO_STATUSES, activityText, cvLabel, finalLinkVisible, nextStatus, videoActorId, wholeSeconds } from "@/lib/video";
import type { LabelDecision, LabelState, LabelSuggestion } from "@/lib/video";
import type { AdminVideo, EditorVideo, PlayerRevision, PlayerVideo, VideoAction, VideoActivity, VideoActor, VideoDecision, VideoEditor, VideoRefusal, VideoStatus, LinkKind, VideoClip, VideoSubmission, VideoSummary, VideoAssignment } from "@/lib/video";
import { setPasswordSql } from "./credentials";
import { footageOpenSql, videoOpenSql } from "./held-players";
import { migratedContactSql } from "@/lib/player-stage";
import { notifyVideoMove } from "./notifications";
import { videoWithdrawable } from "@/lib/withdrawals";
import { deletedKeys, notDeletedSql } from "./deleted-keys";
import { clearTooFewClips } from "./too-few-clips";
import type { PlayerMailDeps } from "./player-event-mail";
import { upgradeOfferOnDelivery } from "./upgrade-offers";
import { footageReceivedMails, videoReadyMails } from "./video-mails";
import { NEW_FOOTAGE_NOT_READY, canSendNewFootage } from "@/lib/live-self-service";
import { nextInRotation } from "@/lib/editor-rotation";
import { queueVideoGhlWrite } from "./video-ghl-writes";
import { OWNER_UNMATCHED, ownerWarning } from "./video-ghl-payload";

/**
 * D1 side of the Video Highlights workflow (plan 0076). No GHL call here. Issue #337 (PR C): a submission and a pass to Player review send the player's emails 21, 22 and 23
 * after their batch, when the route passes a mailer (`PlayerMailDeps`); those sends never fail the move.
 * Every write is one batch that is conditional on the status the rules saw: the event and file rows go first, each `INSERT ... SELECT` from the video only if it is still in that status,
 * and the UPDATE comes last and is what the loser of a race sees change nothing. So a double click or a race writes nothing and answers 409.
 * A move that told someone (issue #89) writes its notifications after its batch, best effort (`notifyVideoMove`), so they can never fail the move.
 */
export class VideoError extends Error { constructor(message: string, readonly status: number) { super(message); } }

const REFUSALS: Record<VideoRefusal, [string, number]> = {
  not_allowed: ["Not allowed.", 403],
  not_assigned: ["Video not found.", 404], // an editor cannot tell another editor's video from a missing one
  own_check: ["The check needs another admin: this video is assigned to you.", 403],
  wrong_status: ["This video is not at that step any more. Reload the board.", 409],
  revision_limit: ["All 3 revision requests have been used.", 409],
};
const stale = () => new VideoError(...REFUSALS.wrong_status);

type VideoRow = {
  id: string; ghl_contact_id: string; player_name: string; status: VideoStatus; assigned_editor_id: string | null; assigned_at: string | null; on_screen_label: string; clip_note: string;
  missing_files_note: string | null; revision_count: number; is_update?: number | null; editor_name: string | null; latest_note: string | null; cv_url: string | null; cv_approved: number; cv_ready: number; cv_team: number; anonymised: number; cv_version: number; /** Issue #699: when the video last went to Final Check, null before the first time. */ sent_at: string | null;
  /** Issue #696: the editor's portal email while no GHL user matches it (the Owner could not be set). Admin only. */
  owner_unmatched_email: string | null;
} & LabelRow & { label_decided_name?: string | null };

/**
 * Issue #367: the on-screen label a video shows now. An approved suggestion wins. A video sent from #367 on (`label_from_cv`) follows the CV until it is done ("{name} · {primary position} ·
 * {year of birth}", the CV's name or else the player's), and keeps the label stored at send time when the CV gives nothing. A video sent before keeps its free-text label, unchanged.
 */
type LabelRow = { status: VideoStatus; player_name?: string | null; on_screen_label: string; label_from_cv: number | null; label_suggestion: string | null; label_state: LabelState | null; label_decided_at?: string | null; cv_name?: string | null; cv_position?: string | null; cv_dob?: string | null };
/** The CV's label parts, from the player's CV answers (`player_cv_answers`, joined as `cva`). Answers that are not JSON read as none. */
const LABEL_COLUMNS = (video: string) => `${video}.on_screen_label, ${video}.label_from_cv, ${video}.label_suggestion, ${video}.label_state, ${video}.label_decided_at,
  json_extract(cva.answers, '$.name') AS cv_name, json_extract(cva.answers, '$.position') AS cv_position, json_extract(cva.answers, '$.personal.dob') AS cv_dob`;
const LABEL_JOIN = (video: string) => `LEFT JOIN player_cv_answers cva ON cva.contact_id = ${video}.ghl_contact_id AND json_valid(cva.answers)`;
const text = (value: unknown) => (typeof value === "string" ? value : "");
export function videoLabel(row: LabelRow): string {
  if (row.label_state === "approved" && row.label_suggestion) return row.label_suggestion;
  if (!row.label_from_cv || row.status === "done") return row.on_screen_label;
  return cvLabel({ name: text(row.cv_name).trim() || row.player_name, position: text(row.cv_position), dob: text(row.cv_dob) }) || row.on_screen_label;
}
/** The suggestion as the admin (with who decided) or the player (without) sees it; null without one. */
const suggestionOf = (row: LabelRow & { label_decided_name?: string | null }, admin: boolean): LabelSuggestion | null =>
  row.label_suggestion && row.label_state ? { text: row.label_suggestion, state: row.label_state, ...(admin ? { decidedBy: row.label_state === "suggested" ? null : row.label_decided_name ?? null, decidedAt: row.label_decided_at ?? null } : {}) } : null;
type FileRow = { video_id: string; kind: "photo" | "clip" | EditKind; url: string; title?: string | null; timestamps?: string | null; duration_seconds?: number | null; link_kind?: LinkKind | null; file_name?: string | null; created_at?: string };
const FILE_COLUMNS = "kind, url, title, timestamps, duration_seconds, link_kind";
/** The boards also need each file's own name and, for the editor's items, when it was added (issue #697, #699). */
const BOARD_FILE_COLUMNS = `${FILE_COLUMNS}, file_name, created_at`;
const clipOf = (file: Omit<FileRow, "video_id">): VideoClip => ({ url: file.url, title: file.title ?? "", timestamps: file.timestamps ?? "", durationSeconds: file.duration_seconds ?? null, linkKind: file.link_kind ?? null });

/** Issue #749: Player Detail's rule (#727). The contact's email comes from the D1 copy: the board reads nothing from GHL. */
const CONTACT_ANONYMISED = contactAnonymisedSql("v.ghl_contact_id", "(SELECT lower(pc.email) FROM player_contacts pc WHERE pc.contact_id = v.ghl_contact_id)");
/** An approved CV in the portal, with its file. */
const CV_APPROVED = `EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = v.ghl_contact_id AND c.status = 'approved' AND (c.file_key <> '' OR NOT ${CONTACT_ANONYMISED}))`;
/** Issue #819: approved by the player, in the portal or as an admin recorded. A CV that staff attached, imported or approved is not, until it is recorded. */
const CV_APPROVED_BY_PLAYER = `EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = v.ghl_contact_id AND ${approvedByPlayerSql("c")})`;
/** Issue #819: a migrated player's CV on file: the GHL link the card shows (copied at the send) or the contact's copy holds, or their approved CV in the portal. It needs no approval for the assignment. */
const CV_ON_FILE = `EXISTS (SELECT 1 FROM player_contacts mc WHERE mc.contact_id = v.ghl_contact_id AND ${migratedContactSql("mc")}
    AND (trim(coalesce(v.cv_url, '')) <> '' OR (json_valid(mc.list_json) AND trim(coalesce(json_extract(mc.list_json, '$.cvUrl'), '')) <> '') OR EXISTS (SELECT 1 FROM player_cvs mp WHERE mp.contact_id = mc.contact_id AND ${approvedPdfSql("mp")})))`;
/** Issue #819: an approved CV with its PDF: when the assignment refuses it, only the player's approval is missing. */
const CV_TEAM_ONLY = `EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = v.ghl_contact_id AND ${approvedPdfSql("c")})`;
/** Issue #819: the CV an assignment needs, of a player who was not anonymised. */
const CV_READY = `(NOT ${CONTACT_ANONYMISED} AND (${CV_APPROVED_BY_PLAYER} OR ${CV_ON_FILE}))`;
/**
 * Issue #819: what the first assignment needs, read before the write for its message and again inside it: that CV and confirmed funds. Each is a subquery of its own in a FROM, because D1
 * refuses an expression nested deeper than 100, and a FROM starts the count again. `id` is the
 * outer video's id and must not use the alias `v`.
 */
const ASSIGNABLE = (id: string) => `EXISTS (SELECT 1 FROM (SELECT v.id FROM player_videos v WHERE v.id = ${id} AND ${CV_READY}) cv_ok JOIN (SELECT v.id FROM player_videos v WHERE v.id = ${id} AND ${footageOpenSql("v.ghl_contact_id")}) funds_ok ON funds_ok.id = cv_ok.id)`;
/**
 * The note of the last real move into the current status: why it was returned or missing. A CapCut save has the same from and to status, so it does not count.
 * An approved CV in `player_cvs` (plan 0075) wins over `cv_url`, the copy of GHL's link: that workflow writes nothing to GHL, so its CV would otherwise read "No CV". Editors never get either.
 * Anonymise keeps the approved status but deletes the file, so such a CV is not approved here. It also blanks `cv_url`, but a card added while it runs keeps GHL's link: an
 * anonymised contact's card therefore reads "No CV" whatever `cv_url` holds.
 */
const BOARD_COLUMNS = `v.id, v.ghl_contact_id, v.player_name, v.status, v.assigned_editor_id, v.assigned_at, v.clip_note, v.missing_files_note, v.revision_count, v.is_update, v.cv_url, e.name AS editor_name,
  ${LABEL_COLUMNS("v")}, d.name AS label_decided_name,
  ${CV_APPROVED} AS cv_approved, ${CV_READY} AS cv_ready, ${CV_TEAM_ONLY} AS cv_team, ${cvVersionSql("v.ghl_contact_id")} AS cv_version,
  ${CONTACT_ANONYMISED} AS anonymised,
  (SELECT MAX(s.created_at) FROM player_video_events s WHERE s.video_id = v.id AND s.to_status = 'final_review' AND s.from_status IS NOT s.to_status) AS sent_at,
  (SELECT e.email FROM video_ghl_writes w WHERE w.video_id = v.id AND w.editor_id = v.assigned_editor_id AND w.owner_done_at IS NULL AND instr(w.last_error, '${OWNER_UNMATCHED}') > 0) AS owner_unmatched_email,
  (SELECT n.note FROM player_video_events n WHERE n.video_id = v.id AND n.to_status = v.status AND n.from_status IS NOT n.to_status ORDER BY n.created_at DESC, n.rowid DESC LIMIT 1) AS latest_note`;
const FROM_BOARD = `FROM player_videos v LEFT JOIN account e ON e.id = v.assigned_editor_id LEFT JOIN account d ON d.id = v.label_decided_by ${LABEL_JOIN("v")}`;
const NEWEST_FIRST = "ORDER BY v.updated_at DESC, v.rowid DESC";

function toCards(rows: readonly VideoRow[], files: readonly FileRow[]): AdminVideo[] {
  const byVideo = new Map<string, FileRow[]>();
  for (const file of files) byVideo.set(file.video_id, [...(byVideo.get(file.video_id) ?? []), file]);
  return rows.map(row => {
    const own = byVideo.get(row.id) ?? [], urls = (kind: FileRow["kind"]) => own.filter(file => file.kind === kind).map(file => file.url);
    const clips = own.filter(file => file.kind === "clip").map(clipOf);
    return {
      // Issue #697, #699: the files' own names, and the editor's items (the newest of each; while the editor works, the final video of an earlier round is marked stale: a revision needs a new one).
      photoNames: own.filter(file => file.kind === "photo").map(file => file.file_name ?? ""), clipNames: own.filter(file => file.kind === "clip").map(file => file.file_name ?? ""),
      deliverables: deliverablesOf(own.map(file => ({ kind: file.kind, url: file.url, created_at: file.created_at ?? "", file_name: file.file_name })), ITEM_STATUSES.includes(row.status) ? row.sent_at : null),
      id: row.id, assignedEditorId: row.assigned_editor_id, contactId: row.ghl_contact_id, playerName: row.player_name, status: row.status, editorName: row.editor_name, assignedAt: row.assigned_at, cvUrl: row.cv_approved ? cvReviewFile(row.ghl_contact_id) : row.anonymised ? "" : row.cv_url ?? "",
      onScreenLabel: videoLabel(row), labelSuggestion: suggestionOf(row, true), clipNote: row.clip_note, missingFilesNote: row.missing_files_note, revisionCount: row.revision_count, latestNote: row.latest_note,
      photos: urls("photo"), clips, finalUrl: urls("final").at(-1) ?? "", capcutUrl: urls("capcut").at(-1) ?? "", ...(row.cv_ready ? {} : { cvNotApproved: row.cv_team ? "team" as const : "player" as const }),
      // Issue #696: no GHL user has the editor's email, so the Owner is not set in GHL.
      ...(row.owner_unmatched_email ? { ownerWarning: ownerWarning(row.owner_unmatched_email) } : {}),
      // Issue #490: new footage from a live player, badged "Update" on both boards.
      ...(row.is_update === 1 ? { update: true as const } : {}),
    };
  });
}

/** Every video, for the admin board, except footage that waits for funds (issue #819, `videoOpenSql`). */
export async function listAdminVideos(database: D1Database): Promise<AdminVideo[]> {
  const [rows, files] = await Promise.all([
    database.prepare(`SELECT ${BOARD_COLUMNS} ${FROM_BOARD} WHERE ${videoOpenSql("v")} ${NEWEST_FIRST}`).all<VideoRow>(),
    database.prepare(`SELECT video_id, ${BOARD_FILE_COLUMNS} FROM player_video_files ORDER BY created_at, rowid`).all<FileRow>(),
  ]);
  // Issue #228: the filming guide line on the admin card, for every player on the board in one read.
  const guides = await filmingGuideByContact(database, [...new Set(rows.results.map(row => row.ghl_contact_id))]);
  return toCards(rows.results, files.results).map(card => ({ ...card, filmingGuide: guides[card.contactId] }));
}

/** The editor board: an editor's own assigned videos; for an admin every assigned video. The contact ID and the admin's note to the player are left out here, on the server. */
export async function listEditingVideos(database: D1Database, actor: VideoActor): Promise<EditorVideo[]> {
  // Issue #819: footage waiting for funds stays off both boards.
  const own = `${actor.kind === "admin" ? "v.assigned_editor_id IS NOT NULL" : "v.assigned_editor_id = ?1"} AND ${videoOpenSql("v")}`;
  const bind = <T extends D1PreparedStatement>(statement: T) => (actor.kind === "admin" ? statement : statement.bind(actor.id));
  const [rows, files] = await Promise.all([
    bind(database.prepare(`SELECT ${BOARD_COLUMNS} ${FROM_BOARD} WHERE ${own} ${NEWEST_FIRST}`)).all<VideoRow>(),
    bind(database.prepare(`SELECT f.video_id, f.kind, f.url, f.title, f.timestamps, f.duration_seconds, f.link_kind, f.file_name, f.created_at FROM player_video_files f JOIN player_videos v ON v.id = f.video_id WHERE ${own} ORDER BY f.created_at, f.rowid`)).all<FileRow>(),
  ]);
  return toCards(rows.results, files.results).map(card => ({
    id: card.id, playerName: card.playerName, status: card.status, editorName: card.editorName, assignedAt: card.assignedAt, onScreenLabel: card.onScreenLabel, clipNote: card.clipNote,
    revisionCount: card.revisionCount, latestNote: card.status === "files_missing" ? null : card.latestNote, photos: card.photos, clips: card.clips, finalUrl: card.finalUrl, capcutUrl: card.capcutUrl,
    photoNames: card.photoNames, clipNames: card.clipNames, deliverables: card.deliverables,
    ...(card.update ? { update: true as const } : {}),
  }));
}

/** Who can be assigned: active staff holding the Highlight Editors hub. */
export async function listEditors(database: D1Database): Promise<VideoEditor[]> {
  return (await database.prepare("SELECT a.id, a.name FROM account a JOIN user_hub_access h ON h.user_id = a.id AND h.hub = 'highlight_editors' WHERE a.role = 'staff' AND a.status = 'active' ORDER BY a.name COLLATE NOCASE, a.id").all<VideoEditor>()).results;
}

/** The newest video of a contact, for the Assets tab of Player Detail; for `staff` the newest one the team may see (issue #819). Read only. */
export async function videoSummary(database: D1Database, contactId: string, { staff = false }: { staff?: boolean } = {}): Promise<VideoSummary | null> {
  // Issue #490: `done_before`, an older video in `done` or a newest video that is new footage (`is_update`), keeps the video step done while new footage is worked on.
  const row = await database.prepare(`SELECT v.id, v.status, (v.is_update = 1 OR EXISTS (SELECT 1 FROM player_videos o WHERE o.ghl_contact_id = v.ghl_contact_id AND o.id <> v.id AND o.status = 'done')) AS done_before
    FROM player_videos v WHERE v.ghl_contact_id = ?${staff ? ` AND ${videoOpenSql("v")}` : ""} ORDER BY v.created_at DESC, v.rowid DESC LIMIT 1`).bind(contactId).first<{ id: string; status: VideoStatus; done_before: number }>();
  if (!row) return null;
  const final = await database.prepare("SELECT url FROM player_video_files WHERE video_id = ? AND kind = 'final' ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(row.id).first<{ url: string }>();
  return { status: row.status, finalUrl: final?.url ?? "", ...(row.done_before === 1 ? { doneBefore: true as const } : {}) };
}

/** The final link of the contact's newest video in `done`, or "" without one. Read only: the portal writes no link to GHL until PR C. */
export async function doneVideoLink(database: D1Database, contactId: string) {
  const row = await database.prepare(`SELECT f.url FROM player_video_files f JOIN player_videos v ON v.id = f.video_id
    WHERE v.ghl_contact_id = ? AND v.status = 'done' AND f.kind = 'final' ORDER BY v.created_at DESC, v.rowid DESC, f.created_at DESC, f.rowid DESC LIMIT 1`).bind(contactId).first<{ url: string }>();
  return row?.url ?? "";
}

export const ACTIVITY_LIMIT = 100;
type ActivityRow = { id: string; actor_id: string; from_status: VideoStatus | null; to_status: VideoStatus; note: string | null; created_at: string; actor_name: string | null; actor_role: string | null; event_kind: string | null; previous_editor_name: string | null; new_editor_name: string | null; added_clips: number | null };

/**
 * A video's activity history, newest first, at most 100 rows (plan 0089). Read only; no GHL call.
 *
 * An admin gets the whole log with account names (a player account reads "Player"; the seed or an account that no longer exists reads "System").
 * An editor gets less, and all of it is decided here, on the server (decision 5, by the owner; do not move it to the browser):
 * - a video that is not assigned to them answers 404 in the words of a missing one, as every other editor route does;
 * - only rows from their assignment on (the latest explicit assignment/handover, or legacy move to `ready_for_editing`; without that event, from `assigned_at`; without either, nothing), so what the admin and the player did before is not sent;
 * - never the note of a `files_missing` move, which is the admin's note to the player;
 * - other people only as "Admin" or "Player"; the editor's own rows carry their own name.
 * The answer has no account ID and no contact data for anyone: `actor_id` is used only to tell the editor's own rows.
 */
export async function listVideoActivity(database: D1Database, id: string, actor: VideoActor): Promise<VideoActivity[]> {
  const video = await database.prepare(`SELECT assigned_editor_id, assigned_at FROM player_videos WHERE id = ? AND ${videoOpenSql("player_videos")}`).bind(id).first<{ assigned_editor_id: string | null; assigned_at: string | null }>();
  const admin = actor.kind === "admin";
  if (!video || (!admin && (actor.kind !== "editor" || video.assigned_editor_id !== actor.id))) throw new VideoError(...REFUSALS.not_assigned);
  const select = `SELECT e.id, e.actor_id, e.from_status, e.to_status, e.note, e.created_at, e.event_kind, a.name AS actor_name, a.role AS actor_role, old.name AS previous_editor_name, target.name AS new_editor_name,
      (SELECT COUNT(*) FROM player_video_files f WHERE e.from_status = 'player_review' AND e.to_status = 'revision' AND f.video_id = e.video_id AND f.kind = 'clip' AND f.id LIKE e.id || ':clip-%') AS added_clips
    FROM player_video_events e LEFT JOIN account a ON a.id = e.actor_id LEFT JOIN account old ON old.id = e.previous_editor_id LEFT JOIN account target ON target.id = e.new_editor_id WHERE e.video_id = ?1`;
  const newestFirst = `ORDER BY e.created_at DESC, e.rowid DESC LIMIT ${ACTIVITY_LIMIT}`;
  let rows: ActivityRow[];
  if (admin) rows = (await database.prepare(`${select} ${newestFirst}`).bind(id).all<ActivityRow>()).results;
  else {
    const assignment = await database.prepare("SELECT rowid AS row, created_at FROM player_video_events WHERE video_id = ? AND (event_kind IN ('assigned', 'reassigned') OR (event_kind IS NULL AND to_status = 'ready_for_editing' AND from_status IS NOT to_status)) ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .bind(id).first<{ row: number; created_at: string }>();
    if (assignment) rows = (await database.prepare(`${select} AND (e.created_at > ?2 OR (e.created_at = ?2 AND e.rowid >= ?3)) ${newestFirst}`).bind(id, assignment.created_at, assignment.row).all<ActivityRow>()).results;
    else if (video.assigned_at) rows = (await database.prepare(`${select} AND e.created_at >= ?2 ${newestFirst}`).bind(id, video.assigned_at).all<ActivityRow>()).results;
    else rows = [];
  }
  const name = (row: ActivityRow) => {
    if (row.actor_role === "player") return "Player";
    // Issue #605: a guardian acting for the player. The team reads the name; an editor reads only the role.
    if (isGuardianRole(row.actor_role)) return admin ? guardianActorLabel(row.actor_name) : "Guardian";
    if (admin) return row.actor_name || "System";
    return row.actor_id === actor.id ? row.actor_name || "You" : "Admin";
  };
  return rows.map(row => ({
    id: row.id, at: row.created_at, actor: name(row), text: row.event_kind === "reassigned" ? (admin ? `Editor changed from ${row.previous_editor_name || "Unknown editor"} to ${row.new_editor_name || "Unknown editor"}` : "Editor changed")
      // Issue #699: a line about an item ("IG Reel added: …") is a row that does not move the video, and its note is its text.
      : row.event_kind === "assigned" ? "Editor assigned" : row.event_kind === "capcut" ? "CapCut link saved" : row.from_status === row.to_status && row.note ? row.note : activityText(row.from_status, row.to_status, row.added_clips ?? 0),
    // A CapCut save's note only repeats its text. An editor never reads why files were missing.
    note: row.from_status === row.to_status || (!admin && row.to_status === "files_missing") ? null : row.note,
  }));
}

type StoredState = { status: VideoStatus; revision_count: number; assigned_editor_id: string | null; ghl_contact_id?: string; player_name?: string | null };
/** Staff actions on one video. A video waiting for funds reads as missing, as the boards leave it out (issue #819). */
const readState = (database: D1Database, id: string) => database.prepare(`SELECT status, revision_count, assigned_editor_id, ghl_contact_id, player_name FROM player_videos WHERE id = ? AND ${videoOpenSql("player_videos")}`).bind(id).first<StoredState>();

function checked(state: StoredState | null, action: VideoAction, actor: VideoActor) {
  if (!state) throw new VideoError("Video not found.", 404);
  const move = nextStatus({ status: state.status, revisionCount: state.revision_count, assignedEditorId: state.assigned_editor_id }, action, actor);
  if (!move.ok) { const [message, status] = REFUSALS[move.reason]; throw new VideoError(message, status); }
  return { state, move };
}

const eventIf = (database: D1Database, id: string, from: VideoStatus, actor: VideoActor, to: VideoStatus, note: string | null, now: string, owner?: string | null, kind: "capcut" | null = null, eventId: string = crypto.randomUUID(), guard?: SqlGuard) =>
  database.prepare(`INSERT INTO player_video_events (id, video_id, actor_id, from_status, to_status, note, created_at, event_kind) SELECT ?, id, ?, status, ?, ?, ?, ? FROM player_videos WHERE id = ? AND status = ?${owner === undefined ? "" : " AND assigned_editor_id IS ?"}${andGuard(guard)}`)
    .bind(eventId, videoActorId(actor), to, note, now, kind, id, from, ...(owner === undefined ? [] : [owner]), ...(guard?.values ?? []));
/** A file row: a link, or an uploaded file with its R2 key; a clip with its title, timestamps and length (issue #88), and what a link is (issue #823). */
type FileDetails = { title?: string; timestamps?: string; durationSeconds?: number | null; linkKind?: LinkKind | null; fileKey?: string | null; /** Issue #697, #699: the name the file is shown and downloaded as. */ fileName?: string | null };
/** `guard` adds a SQL condition (issue #163: none of the submission's files was deleted). */
type SqlGuard = { sql: string; values: unknown[] } | undefined;
const andGuard = (guard: SqlGuard) => (guard ? ` AND ${guard.sql}` : "");
const fileIf = (database: D1Database, id: string, from: VideoStatus, kind: FileRow["kind"], url: string, now: string, details: FileDetails = {}, owner?: string | null, fileId: string = crypto.randomUUID(), guard?: SqlGuard) =>
  database.prepare(`INSERT INTO player_video_files (id, video_id, kind, url, title, timestamps, duration_seconds, link_kind, file_key, file_name, created_at) SELECT ?, id, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM player_videos WHERE id = ? AND status = ?${owner === undefined ? "" : " AND assigned_editor_id IS ?"}${andGuard(guard)}`)
    .bind(fileId, kind, url, details.title || null, details.timestamps || null, wholeSeconds(details.durationSeconds), details.linkKind ?? null, details.fileKey ?? null, details.fileName || null, now, id, from, ...(owner === undefined ? [] : [owner]), ...(guard?.values ?? []));

async function finish(database: D1Database, statements: D1PreparedStatement[]) {
  const results = await database.batch(statements);
  if ((results.at(-1)?.meta.changes ?? 0) !== 1) throw stale();
}

/** Step 2b: the admin's note is kept on the video and shown on the player's card. The email comes with PR C. */
export async function markFilesMissing(database: D1Database, id: string, actor: VideoActor, note: string, now = new Date().toISOString()) {
  const { state, move } = checked(await readState(database, id), "mark_missing", actor);
  await finish(database, [
    eventIf(database, id, state.status, actor, move.status, note, now),
    database.prepare("UPDATE player_videos SET status = ?, missing_files_note = ?, updated_at = ? WHERE id = ? AND status = ?").bind(move.status, note, now, id, state.status),
  ]);
  await notifyVideoMove(database, id, move.status, actor, now);
}

const ROTATION_TRIES = 5;
/**
 * Issue #696: the initial assignment picks the next active Highlight Editor by true round robin (`nextInRotation`): the pointer, `video_editor_rotation.last_editor_id`, is written in the
 * same batch as the assignment, and that batch writes nothing when the pointer moved since it was read. Two Assigns at once therefore never take the same "next": the loser looks again
 * and takes the one after. This replaces plan 0093's fewest-open rule. Handovers keep the original deadline and workflow stage and leave the pointer alone.
 * The batch also queues the GHL job (`queueVideoGhlWrite`: tags, contact type and Owner on the first assignment, Owner on a handover); the caller runs it after the answer.
 */
export async function assignEditor(database: D1Database, id: string, actor: VideoActor, input: VideoAssignment = {}, now = new Date().toISOString()) {
  for (let round = 1; ; round++) {
    if (await assignOnce(database, id, actor, input, now)) return;
    // Only the round robin can lose to another Assign for a reason that a second look fixes (the pointer moved). A handover that wrote nothing is stale.
    if ("action" in input || round >= ROTATION_TRIES) throw stale();
  }
}

async function assignOnce(database: D1Database, id: string, actor: VideoActor, input: VideoAssignment, now: string): Promise<boolean> {
  const reassign = "action" in input;
  const { state, move } = checked(await readState(database, id), reassign ? "reassign" : "assign", actor);
  // Issue #819: footage goes to an editor only with a CV the player approved (the disabled button is not the only guard). A handover is of a video an editor already has, so it is left alone.
  if (!reassign) {
    const cv = await database.prepare(`SELECT ${ASSIGNABLE("asked.id")} AS ready, (SELECT ${CV_TEAM_ONLY} FROM player_videos v WHERE v.id = asked.id) AS team FROM player_videos asked WHERE asked.id = ?`).bind(id).first<{ ready: number; team: number }>();
    if (!cv?.ready) throw new VideoError(cv?.team ? CV_TEAM_APPROVED : CV_NOT_APPROVED, 409);
  }
  if (reassign && (state.assigned_editor_id !== input.expectedEditorId || state.status !== input.expectedStatus)) throw stale();
  if (reassign && state.assigned_editor_id === input.editorId) throw new VideoError("Choose a different editor.", 409);
  const editors = await listEditors(database);
  if (!editors.length) throw new VideoError(NO_EDITORS, 409);
  let editorId: string, pointer: string | null = null;
  if (reassign) {
    if (!editors.some(editor => editor.id === input.editorId)) throw new VideoError("Choose someone with Highlight Editors access.", 409);
    editorId = input.editorId;
  } else {
    pointer = (await database.prepare("SELECT last_editor_id FROM video_editor_rotation WHERE id = 1").first<{ last_editor_id: string | null }>())?.last_editor_id ?? null;
    editorId = nextInRotation(editors.map(editor => editor.id), pointer)!;
  }
  // Identical predicates on event and update: a changed owner/stage or lost eligibility writes neither. The round robin adds the pointer it read and `ASSIGNABLE`, so an approval, the
  // funds or the player that went away since the check above assigns nothing; the next round's check then says why.
  const guard = `id = ? AND status = ? AND assigned_editor_id IS ?
    AND EXISTS (SELECT 1 FROM account a JOIN user_hub_access h ON h.user_id = a.id AND h.hub = 'highlight_editors' WHERE a.id = ? AND a.role = 'staff' AND a.status = 'active')`;
  const expected = [id, state.status, state.assigned_editor_id, editorId], eventId = crypto.randomUUID(), moved = "EXISTS (SELECT 1 FROM player_video_events WHERE id = ?)";
  const results = await database.batch([
    // The event is the one place the guard and the pointer are checked; the statements after it run only when it was written.
    database.prepare(`INSERT INTO player_video_events (id, video_id, actor_id, from_status, to_status, created_at, event_kind, previous_editor_id, new_editor_id)
      SELECT ?, id, ?, status, ?, ?, ?, assigned_editor_id, ? FROM player_videos WHERE ${guard}${reassign ? "" : ` AND ${ASSIGNABLE("player_videos.id")} AND (SELECT last_editor_id FROM video_editor_rotation WHERE id = 1) IS ?`}`)
      .bind(eventId, actor.id, move.status, now, reassign ? "reassigned" : "assigned", editorId, ...expected, ...(reassign ? [] : [pointer])),
    ...(reassign ? [] : [database.prepare(`INSERT INTO video_editor_rotation (id, last_editor_id, updated_at) SELECT 1, ?, ? WHERE ${moved} ON CONFLICT(id) DO UPDATE SET last_editor_id = excluded.last_editor_id, updated_at = excluded.updated_at`).bind(editorId, now, eventId)]),
    queueVideoGhlWrite(database, { videoId: id, editorId, withTags: !reassign, at: now, eventId }),
    reassign
      ? database.prepare(`UPDATE player_videos SET assigned_editor_id = ?, updated_at = ? WHERE ${guard} AND ${moved}`).bind(editorId, now, ...expected, eventId)
      : database.prepare(`UPDATE player_videos SET status = ?, assigned_editor_id = ?, assigned_at = ?, missing_files_note = NULL, updated_at = ? WHERE ${guard} AND ${moved}`).bind(move.status, editorId, now, now, ...expected, eventId),
  ]);
  return (results.at(-1)?.meta.changes ?? 0) === 1;
}

/**
 * Step 5a: an admin passes the video to the player, which restarts the 3-day clock, or returns it to the editor with a note. Issue #337: a pass sends email 22 (every pass, keyed
 * by this move's event). Issue #363: the Two Window upgrade offer (email 23) opens on delivery (`decidePlayerVideo`), no longer here.
 */
export async function finalCheck(database: D1Database, id: string, actor: VideoActor, input: { decision: "pass" } | { decision: "return"; note: string }, now = new Date().toISOString(), mail?: PlayerMailDeps) {
  const action = input.decision === "pass" ? "pass_check" : "return_check";
  const { state, move } = checked(await readState(database, id), action, actor);
  const eventId = crypto.randomUUID();
  await finish(database, [
    eventIf(database, id, state.status, actor, move.status, input.decision === "return" ? input.note : null, now, undefined, null, eventId),
    input.decision === "pass"
      ? database.prepare("UPDATE player_videos SET status = ?, review_sent_at = ?, updated_at = ? WHERE id = ? AND status = ?").bind(move.status, now, now, id, state.status)
      : database.prepare("UPDATE player_videos SET status = ?, updated_at = ? WHERE id = ? AND status = ?").bind(move.status, now, id, state.status),
  ]);
  await notifyVideoMove(database, id, move.status, actor, now);
  if (move.status === "player_review" && state.ghl_contact_id) {
    await videoReadyMails(database, mail, { videoId: id, eventId, contactId: state.ghl_contact_id, revisionCount: state.revision_count, passedAt: now });
  }
}

/** Step 5: the editor starts. */
export async function startEditing(database: D1Database, id: string, actor: VideoActor, now = new Date().toISOString()) {
  const { state, move } = checked(await readState(database, id), "start", actor);
  await finish(database, [
    eventIf(database, id, state.status, actor, move.status, null, now, state.assigned_editor_id),
    database.prepare("UPDATE player_videos SET status = ?, updated_at = ? WHERE id = ? AND status = ? AND assigned_editor_id IS ?").bind(move.status, now, id, state.status, state.assigned_editor_id),
  ]);
}

/** The editor's bucket as these writes need it (plan 0094): an uploaded file must still be there, and a replaced one is deleted. */
export type EditFiles = Pick<R2Bucket, "head" | "delete">;
const GONE = "An uploaded file could not be found. Upload it again.";
/**
 * The R2 key of an uploaded file of this video's contact, or null for a link. A file of another contact's folder is not found. Issue #699: with `item`, the stored object must also be within
 * that item's size limit (the upload steps check the declared size; this is the last word), or it is deleted and refused (413).
 */
async function editedKey(files: (EditFiles) | undefined, contactId: string | undefined, url: string, item?: EditKind, linkedElsewhere?: (key: string) => Promise<boolean>) {
  const id = footageIdOf(url);
  if (!id) return null;
  const key = contactId ? editKey(contactId, id) : "", head = files && key ? await files.head(key).catch(() => null) : null;
  if (!files || !key || !head) throw new VideoError(GONE, 400);
  // One stored file per item: a file another item or video already uses is refused, before anything could delete it.
  if (linkedElsewhere && await linkedElsewhere(key)) throw new VideoError("That file is already used by another item. Upload it again.", 409);
  if (item && head.size > maxEditBytes(item)) { await files.delete(key).catch(() => undefined); throw new VideoError(editTooLarge(item), 413); }
  return key;
}
/** What a deliverable row stores besides its link (issue #699): the R2 key of an uploaded file and the name it is downloaded as, `<Player>_<Item>_Rev<n>.<ext>`; a link has neither. */
async function storedItem(database: D1Database, videoId: string, files: EditFiles | undefined, state: StoredState, item: DeliverableItem, url: string) {
  const linkedElsewhere = async (key: string) => !!(await database.prepare("SELECT 1 AS one FROM player_video_files WHERE file_key = ? AND NOT (video_id = ? AND kind = ?) LIMIT 1").bind(key, videoId, item).first());
  const fileKey = await editedKey(files, state.ghl_contact_id, url, item, linkedElsewhere), id = footageIdOf(url);
  return { fileKey, fileName: fileKey && id ? deliverableFileName(state.player_name ?? "", item, state.revision_count + 1, id.split(".").pop() ?? "") : null };
}
/** The keys of the uploaded files of these kinds, read before they are replaced. */
async function storedKeys(database: D1Database, id: string, kinds: readonly FileRow["kind"][]) {
  if (!kinds.length) return [];
  const { results } = await database.prepare(`SELECT file_key FROM player_video_files WHERE video_id = ? AND file_key IS NOT NULL AND kind IN (${kinds.map(() => "?").join(",")})`).bind(id, ...kinds).all<{ file_key: string }>();
  return results.map(row => row.file_key);
}
/** One row per item and video: the rows of this kind go before the new one is written, in the same conditional batch. */
const replaceIf = (database: D1Database, id: string, from: VideoStatus, kind: FileRow["kind"], owner: string | null, guard?: SqlGuard) =>
  database.prepare(`DELETE FROM player_video_files WHERE video_id = ? AND kind = ? AND EXISTS (SELECT 1 FROM player_videos WHERE id = ? AND status = ? AND assigned_editor_id IS ?${andGuard(guard)})`).bind(id, kind, id, from, owner, ...(guard?.values ?? []));
/** Best effort, after the batch: the replaced uploads of the editor's folder leave the bucket, unless a row still links them. */
async function dropReplaced(database: D1Database, files: EditFiles | undefined, keys: readonly string[], kept: readonly (string | null)[]) {
  for (const key of keys) {
    if (!key.includes("/edits/") || kept.includes(key)) continue;
    if (await database.prepare("SELECT 1 AS one FROM player_video_files WHERE file_key = ? LIMIT 1").bind(key).first()) continue;
    await files?.delete(key).catch(() => console.error(JSON.stringify({ event: "video_file_delete_failed" })));
  }
}

/** When the video last went to Final Check, or null before the first time: a final video older than this was sent already, so a revision needs a new one (issue #699). */
const lastSentAt = async (database: D1Database, id: string) => (await database.prepare("SELECT MAX(created_at) AS at FROM player_video_events WHERE video_id = ? AND to_status = 'final_review' AND from_status IS NOT to_status").bind(id).first<{ at: string | null }>())?.at ?? null;
/** The items attached for this round (issue #699): one row of each kind, the final video only if it was added after the last send. */
async function attachedItems(database: D1Database, id: string, sentAt: string | null): Promise<DeliverableItem[]> {
  const { results } = await database.prepare(`SELECT kind, url, created_at FROM player_video_files WHERE video_id = ? AND kind IN (${DELIVERABLE_ITEMS.map(() => "?").join(",")}) ORDER BY created_at, rowid`).bind(id, ...DELIVERABLE_ITEMS).all<{ kind: string; url: string; created_at: string }>();
  return deliverablesOf(results, sentAt).filter(row => !row.stale).map(row => row.item);
}
/**
 * The send's last word, repeated on every statement of its batch (issue #699): all 5 items are attached for this round, counting the final video and CapCut item the request itself brings.
 * An item removed between the read and the batch then writes nothing, and the answer is the stale 409.
 */
function itemsGuard(sentAt: string | null, input: { finalUrl?: string; capcutUrl?: string }): { sql: string; values: unknown[] } {
  const has = (kind: DeliverableItem, fresh = false) => `EXISTS (SELECT 1 FROM player_video_files f WHERE f.video_id = player_videos.id AND f.kind = '${kind}'${fresh ? " AND (? IS NULL OR f.created_at > ?)" : ""})`;
  return {
    sql: [`(? OR ${has("final", true)})`, `(? OR ${has("capcut")})`, has("ig_reel"), has("ig_thumbnail"), has("yt_cover")].join(" AND "),
    values: [input.finalUrl ? 1 : 0, sentAt, sentAt, input.capcutUrl ? 1 : 0],
  };
}

/**
 * Steps 5 and 8: the editor's items go to Final Check for first and revised videos alike (decision 2). Issue #699: all 5 must be attached (`DELIVERABLE_ITEMS`), and the final video must be one
 * added since the last send; the server refuses with 409 otherwise, the button is not the only guard. The items are normally saved one by one (`saveItem`) and `input` is empty. A final video
 * (an upload or a link) and a CapCut item in `input` are saved in the same move, as before: a new one replaces the old.
 */
export async function submitFinal(database: D1Database, id: string, actor: VideoActor, input: { finalUrl?: string; capcutUrl?: string } = {}, now = new Date().toISOString(), files?: EditFiles) {
  const { state, move } = checked(await readState(database, id), "submit_final", actor);
  const final = input.finalUrl ? await storedItem(database, id, files, state, "final", input.finalUrl) : null, capcut = input.capcutUrl ? await storedItem(database, id, files, state, "capcut", input.capcutUrl) : null;
  const sentAt = await lastSentAt(database, id), attached = await attachedItems(database, id, sentAt);
  const missing = DELIVERABLE_ITEMS.filter(item => !attached.includes(item) && !(item === "final" && input.finalUrl) && !(item === "capcut" && input.capcutUrl));
  if (missing.length) throw new VideoError(missingMessage(missing, sentAt !== null), 409);
  const kinds: DeliverableItem[] = [...(input.finalUrl ? ["final" as const] : []), ...(input.capcutUrl ? ["capcut" as const] : [])], old = await storedKeys(database, id, kinds), owner = state.assigned_editor_id;
  const guard = itemsGuard(sentAt, input);
  await finish(database, [
    eventIf(database, id, state.status, actor, move.status, null, now, owner, null, undefined, guard),
    ...kinds.map(kind => replaceIf(database, id, state.status, kind, owner, guard)),
    ...(input.finalUrl && final ? [fileIf(database, id, state.status, "final", input.finalUrl, now, final, owner, undefined, guard)] : []),
    ...(input.capcutUrl && capcut ? [fileIf(database, id, state.status, "capcut", input.capcutUrl, now, capcut, owner, undefined, guard)] : []),
    database.prepare(`UPDATE player_videos SET status = ?, updated_at = ? WHERE id = ? AND status = ? AND assigned_editor_id IS ?${andGuard(guard)}`).bind(move.status, now, id, state.status, owner, ...guard.values),
  ]);
  await dropReplaced(database, files, old, [final?.fileKey ?? null, capcut?.fileKey ?? null]);
  await notifyVideoMove(database, id, move.status, actor, now);
}

/** The video as an editor's item write needs it: found (404 for a missing video or another editor's), and at one of the `statuses` (409). */
async function itemTarget(database: D1Database, id: string, actor: VideoActor, statuses: readonly VideoStatus[]) {
  const state = await readState(database, id);
  if (!state || (actor.kind !== "admin" && state.assigned_editor_id !== actor.id)) throw new VideoError("Video not found.", 404);
  if (!statuses.includes(state.status)) throw stale();
  return state;
}

/** A CapCut item on its own: no move, and it replaces the one before. Only the assigned editor or an admin, and only while the video is being worked on. */
export async function saveCapcut(database: D1Database, id: string, actor: VideoActor, url: string, now = new Date().toISOString(), files?: EditFiles) {
  const state = await itemTarget(database, id, actor, CAPCUT_STATUSES);
  const stored = await storedItem(database, id, files, state, "capcut", url), old = await storedKeys(database, id, ["capcut"]);
  await finish(database, [
    eventIf(database, id, state.status, actor, state.status, "CapCut link saved", now, state.assigned_editor_id, "capcut"),
    replaceIf(database, id, state.status, "capcut", state.assigned_editor_id),
    fileIf(database, id, state.status, "capcut", url, now, stored, state.assigned_editor_id),
    database.prepare("UPDATE player_videos SET updated_at = ? WHERE id = ? AND status = ? AND assigned_editor_id IS ?").bind(now, id, state.status, state.assigned_editor_id),
  ]);
  await dropReplaced(database, files, old, [stored.fileKey]);
}

/**
 * Issue #699: one item saved (a file uploaded to R2 or, for the final video and CapCut, a typed link), in the editing steps only. It replaces the item's old row, and an old uploaded file leaves
 * the bucket. Nothing moves; the activity log gets a line ("IG Reel added: Zaire Wharton_IG Reel_Rev1.mov") so older versions stay in the history.
 */
export async function saveItem(database: D1Database, id: string, actor: VideoActor, item: DeliverableItem, url: string, now = new Date().toISOString(), files?: EditFiles) {
  const state = await itemTarget(database, id, actor, ITEM_STATUSES), owner = state.assigned_editor_id;
  const stored = await storedItem(database, id, files, state, item, url), old = await storedKeys(database, id, [item]);
  const had = !!(await database.prepare("SELECT 1 AS one FROM player_video_files WHERE video_id = ? AND kind = ? LIMIT 1").bind(id, item).first());
  const note = `${deliverableLabel(item)} ${had ? "replaced" : "added"}${stored.fileName ? `: ${stored.fileName}` : " (link)"}`;
  await finish(database, [
    eventIf(database, id, state.status, actor, state.status, note, now, owner),
    replaceIf(database, id, state.status, item, owner),
    fileIf(database, id, state.status, item, url, now, stored, owner),
    database.prepare("UPDATE player_videos SET updated_at = ? WHERE id = ? AND status = ? AND assigned_editor_id IS ?").bind(now, id, state.status, owner),
  ]);
  await dropReplaced(database, files, old, [stored.fileKey]);
}

/** Issue #699: removes an item (Editing and Revision only). The row goes, an uploaded file is deleted from R2 (a link is just cleared), and the activity log says so. An item that is not there is a no-op. */
export async function removeItem(database: D1Database, id: string, actor: VideoActor, item: DeliverableItem, now = new Date().toISOString(), files?: EditFiles) {
  const state = await itemTarget(database, id, actor, ITEM_STATUSES), owner = state.assigned_editor_id;
  if (!(await database.prepare("SELECT 1 AS one FROM player_video_files WHERE video_id = ? AND kind = ? LIMIT 1").bind(id, item).first())) return;
  const old = await storedKeys(database, id, [item]);
  await finish(database, [
    eventIf(database, id, state.status, actor, state.status, `${deliverableLabel(item)} removed`, now, owner),
    replaceIf(database, id, state.status, item, owner),
    database.prepare("UPDATE player_videos SET updated_at = ? WHERE id = ? AND status = ? AND assigned_editor_id IS ?").bind(now, id, state.status, owner),
  ]);
  await dropReplaced(database, files, old, []);
}

/**
 * The player's side (PR B). The contact always comes from `resolveOwnContact`, so no ID from a request reaches these. An open video comes before a finished one;
 * there is only ever one of each in a real run, because a finished video also blocks a new submission.
 */
type OwnRow = { id: string; revision_count: number; assigned_editor_id: string | null; clip_note: string; missing_files_note: string | null } & LabelRow;
const ownRow = (database: D1Database, contactId: string) =>
  database.prepare(`SELECT v.id, v.status, v.revision_count, v.assigned_editor_id, v.player_name, v.clip_note, v.missing_files_note, ${LABEL_COLUMNS("v")} FROM player_videos v ${LABEL_JOIN("v")}
    WHERE v.ghl_contact_id = ? ORDER BY v.status = 'done', v.created_at DESC, v.rowid DESC LIMIT 1`).bind(contactId).first<OwnRow>();

type MoveRow = { id: string; actor_id: string; /** Issue #605: the actor's role, so a guardian's request counts as the player's. */ actor_role?: string | null; from_status: VideoStatus | null; to_status: VideoStatus; note: string | null; created_at: string };
/**
 * The player's revision requests (issue #138), oldest first (`created_at`, then `rowid`). A request is a move from player_review to revision by the player themself.
 * Only real moves count (from differs from to), so a saved CapCut link or an assignment changes nothing. Staff moves decide the state; none of their notes or names is returned.
 * A clip belongs to a request only by its ID, `<event ID>:clip-<n>` (`decidePlayerVideo`), on the same video; never by URL or time.
 */
export function playerRevisions(moves: readonly MoveRow[], clips: readonly { id: string; kind: string; url: string; title?: string | null }[], playerId: string, status: VideoStatus): PlayerRevision[] {
  const requests = moves.flatMap((move, at) => (move.from_status === "player_review" && move.to_status === "revision" && (move.actor_id === playerId || isGuardianRole(move.actor_role)) ? [{ move, at }] : []));
  return requests.map(({ move, at }, index) => ({
    number: index + 1, requestedAt: move.created_at, note: move.note ?? "",
    clips: clips.filter(file => file.kind === "clip" && file.id.startsWith(`${move.id}:clip-`)).map(file => ({ title: file.title ?? "", url: file.url })),
    state: index === requests.length - 1 && status === "done" ? "approved" : moves.slice(at + 1).some(later => later.to_status === "player_review") ? "returned" : "with_editor",
  }));
}

/**
 * A player's own video in the words of `PlayerVideo`, or null without one. The missing-files note shows only while it is the reason for the status, and the final link only once it passed the admin's check.
 * `playerId` is the signed-in player's account: only their own requests are listed in `revisions`.
 */
export async function readPlayerVideo(database: D1Database, contactId: string, playerId: string): Promise<PlayerVideo | null> {
  const row = await ownRow(database, contactId);
  if (!row) return null;
  const kinds = ["photo", "clip", ...PLAYER_DELIVERABLE_ITEMS];
  const { results } = await database.prepare(`SELECT id, ${FILE_COLUMNS}, file_name FROM player_video_files WHERE video_id = ? AND kind IN (${kinds.map(() => "?").join(",")}) ORDER BY created_at, rowid`).bind(row.id, ...kinds).all<Omit<FileRow, "video_id"> & { id: string }>();
  const { results: moves } = await database.prepare("SELECT e.id, e.actor_id, a.role AS actor_role, e.from_status, e.to_status, e.note, e.created_at FROM player_video_events e LEFT JOIN account a ON a.id = e.actor_id WHERE e.video_id = ? AND e.from_status IS NOT e.to_status ORDER BY e.created_at, e.rowid").bind(row.id).all<MoveRow>();
  const urls = (kind: FileRow["kind"]) => results.filter(file => file.kind === kind).map(file => file.url);
  return {
    status: row.status, onScreenLabel: videoLabel(row), labelSuggestion: suggestionOf(row, false), clipNote: row.clip_note, missingFilesNote: row.status === "files_missing" ? row.missing_files_note : null,
    revisionsLeft: Math.max(0, MAX_REVISIONS - row.revision_count), photos: urls("photo"), clips: results.filter(file => file.kind === "clip").map(clipOf), finalUrl: finalLinkVisible(row.status) ? urls("final").at(-1) ?? "" : "",
    // Issues #699 and #760: from Player Review on the player sees every item but CapCut; before that none of them has passed the admin's check.
    ...(finalLinkVisible(row.status) ? { deliverables: deliverablesOf(results.map(file => ({ ...file, created_at: "" })), null).flatMap(({ item, url, fileName }) => (isPlayerItem(item) ? [{ item, url, fileName }] : [])) } : {}),
    revisions: playerRevisions(moves, results, playerId, row.status),
    // Issue #163: the video's ID reaches the player only while they may withdraw it (before an editor has it); otherwise it stays on the server.
    ...(videoWithdrawable({ status: row.status, assignedEditorId: row.assigned_editor_id }) ? { id: row.id, canWithdraw: true } : {}),
  };
}

const COMPLETE = "Your highlight video is already complete.";
/** `UPLOAD_MESSAGES.gone` in video-files.ts, which imports this file. */
const UPLOAD_GONE = "An uploaded file could not be found. Upload it again.";
/** A row of the event log with a from status of its own: the `uploaded` stop of a submission is logged, but the row only moves once, in the UPDATE that ends the batch. */
const stepIf = (database: D1Database, id: string, current: VideoStatus, actor: VideoActor, from: VideoStatus | null, to: VideoStatus, now: string, guard?: SqlGuard) =>
  database.prepare(`INSERT INTO player_video_events (id, video_id, actor_id, from_status, to_status, note, created_at) SELECT ?, id, ?, ?, ?, NULL, ? FROM player_videos WHERE id = ? AND status = ?${andGuard(guard)}`).bind(crypto.randomUUID(), videoActorId(actor), from, to, now, id, current, ...(guard?.values ?? []));

/**
 * Steps 1, 2 and 2b. A submission goes straight on to Review, because `uploaded` has no button for anyone: the admin's actions start at `admin_review` (acceptance 14 and 16). Both steps are in the event log.
 * Sending links again replaces the photos and clips and clears the note. A GHL video link (decision 5), a video in progress or a finished one refuses, and the insert repeats that check, so a race cannot make two.
 */
/** A checked submission whose uploaded files were matched to the player's own R2 keys (`resolveFootage`): a link has a null key. */
export type StoredSubmission = Omit<VideoSubmission, "photos" | "clips"> & { photos: { url: string; fileKey: string | null; fileName?: string | null }[]; clips: (VideoClip & { fileKey: string | null; fileName?: string | null })[] };
/** Issue #337: each submission that wrote sends email 21 after its batch (at most one a day per player: `footageReceivedMails`). */
/**
 * Issue #367: `player.label` is the CV label at this send (`cvLabelFor`), stored as the fallback and marking the video as one whose label follows the CV. The player's suggestion waits
 * for the staff member doing the footage check; sending the same text that was approved keeps the approval, anything else starts a new suggestion (or none).
 */
/**
 * Issue #490: `player.update` is new footage from a live player (the route checks live): a new video, marked `is_update`, once the newest video is done or, with none, a GHL highlight
 * link is on file. It goes through the normal board; the finished video stays until the new one is done. Without `update`, a done video or a GHL link still refuses.
 */
export async function submitPlayerVideo(database: D1Database, player: { contactId: string; name: string; cvUrl: string; videoUrl: string; label?: string; update?: boolean }, actor: VideoActor, input: StoredSubmission, now = new Date().toISOString(), mail?: PlayerMailDeps) {
  const row = await ownRow(database, player.contactId), update = Boolean(player.update);
  if (update && !canSendNewFootage(row, Boolean(player.videoUrl))) throw new VideoError(row ? "You already have a video in progress." : NEW_FOOTAGE_NOT_READY, 409);
  if (!update && row && !PLAYER_EDITABLE.includes(row.status)) throw new VideoError(row.status === "done" ? COMPLETE : "You already have a video in progress.", 409);
  if (!update && !row && player.videoUrl) throw new VideoError(COMPLETE, 409);
  // Issue #163: a file of a withdrawn submission is never linked again. Every statement repeats the check, so a withdrawal that commits between `resolveFootage` and this batch
  // makes the whole batch write nothing, and the answer is the "upload it again" 400.
  const keys = [...input.photos, ...input.clips].flatMap(item => (item.fileKey ? [item.fileKey] : [])), clean = notDeletedSql(keys);
  const goneOr = async (error: unknown) => { if ((await deletedKeys(database, keys)).size) throw new VideoError(UPLOAD_GONE, 400); throw error; };
  const links = (id: string, current: VideoStatus) => [...input.photos.map(photo => fileIf(database, id, current, "photo", photo.url, now, { fileKey: photo.fileKey, fileName: photo.fileName }, undefined, undefined, clean)), ...input.clips.map(clip => fileIf(database, id, current, "clip", clip.url, now, clip, undefined, undefined, clean))];
  const cv = player.cvUrl || null, label = player.label || player.name, suggestion = input.labelSuggestion || null;
  const keepApproval = Boolean(row && !update && suggestion && row.label_state === "approved" && row.label_suggestion === suggestion);
  const state: LabelState | null = suggestion ? (keepApproval ? "approved" : "suggested") : null;
  if (!row || update) {
    const { move } = checked({ status: "uploaded", revision_count: 0, assigned_editor_id: null }, "submit", actor), id = crypto.randomUUID();
    // A first video: no video at all. New footage (issue #490): no open video; the done ones stay.
    const none = `NOT EXISTS (SELECT 1 FROM player_videos WHERE ghl_contact_id = ?${update ? " AND status <> 'done'" : ""})`;
    const results = await database.batch([
      database.prepare(`INSERT INTO player_videos (id, ghl_contact_id, player_name, status, on_screen_label, label_from_cv, label_suggestion, label_state, clip_note, cv_url, is_update, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ? WHERE ${none}${andGuard(clean)}`).bind(id, player.contactId, player.name, move.status, label, suggestion, state, input.clipNote, cv, update ? 1 : 0, now, now, player.contactId, ...(clean?.values ?? [])),
      stepIf(database, id, move.status, actor, null, "uploaded", now),
      stepIf(database, id, move.status, actor, "uploaded", move.status, now),
      ...links(id, move.status),
      // Issue #822: footage removes the player's "not enough clips yet" mark.
      clearTooFewClips(database, actor.id, id, now),
    ]);
    if ((results[0]?.meta.changes ?? 0) !== 1) await goneOr(new VideoError("You already have a video in progress.", 409));
    await notifyVideoMove(database, id, move.status, actor, now);
    await footageReceivedMails(database, mail, { contactId: player.contactId, accountId: actor.id, videoId: id, clips: input.clips });
    return;
  }
  const first = row.status === "files_missing" ? checked(row, "correct", actor).move : null;
  const { move } = checked({ ...row, status: first ? first.status : row.status }, "submit", actor);
  await finish(database, [
    ...(first ? [stepIf(database, row.id, row.status, actor, row.status, first.status, now, clean)] : []),
    stepIf(database, row.id, row.status, actor, "uploaded", move.status, now, clean),
    database.prepare(`DELETE FROM player_video_files WHERE video_id = ? AND kind IN ('photo','clip') AND EXISTS (SELECT 1 FROM player_videos WHERE id = ? AND status = ?)${andGuard(clean)}`).bind(row.id, row.id, row.status, ...(clean?.values ?? [])),
    ...links(row.id, row.status),
    // A resend is a send: the label follows the CV from now on (the form showed the CV label). A kept approval keeps who decided it; a new suggestion clears the old decision.
    database.prepare(`UPDATE player_videos SET status = ?, on_screen_label = ?, label_from_cv = 1, label_suggestion = ?, label_state = ?${keepApproval ? "" : ", label_decided_by = NULL, label_decided_at = NULL"}, clip_note = ?, cv_url = ?, missing_files_note = NULL, updated_at = ? WHERE id = ? AND status = ?${andGuard(clean)}`)
      .bind(move.status, label, suggestion, state, input.clipNote, cv, now, row.id, row.status, ...(clean?.values ?? [])),
  ]).catch(goneOr);
  await notifyVideoMove(database, row.id, move.status, actor, now);
  await footageReceivedMails(database, mail, { contactId: player.contactId, accountId: actor.id, videoId: row.id, clips: input.clips });
}

/** Issue #367: the CV label of a contact now, from its CV answers, with `fallbackName` when the CV has no name. The route stores it at each send. */
export async function cvLabelFor(database: D1Database, contactId: string, fallbackName: string): Promise<string> {
  const row = await database.prepare("SELECT json_extract(answers, '$.name') AS cv_name, json_extract(answers, '$.position') AS cv_position, json_extract(answers, '$.personal.dob') AS cv_dob FROM player_cv_answers WHERE contact_id = ? AND json_valid(answers)")
    .bind(contactId).first<{ cv_name: unknown; cv_position: unknown; cv_dob: unknown }>().catch(() => null);
  return cvLabel({ name: text(row?.cv_name).trim() || fallbackName, position: text(row?.cv_position), dob: text(row?.cv_dob) });
}

export const LABEL_DECIDED = "This label suggestion has already been decided. Reload the board.";
/**
 * Issue #367 (decision Q3, assumed): the staff member doing the footage check (an admin with the video board) approves a suggested label (the label becomes the suggestion) or
 * declines it (the label goes back to the CV's). Only a suggestion still waiting can be decided, and not on a finished video; the guarded UPDATE makes a double click a 409.
 * Who decided and when are stored on the video, and the activity log reads them. A video waiting for funds reads as missing, as on the boards.
 */
export async function decideVideoLabel(database: D1Database, id: string, actor: VideoActor, decision: LabelDecision, now = new Date().toISOString()) {
  if (actor.kind !== "admin") throw new VideoError(...REFUSALS.not_allowed);
  const row = await database.prepare(`SELECT status, label_state FROM player_videos WHERE id = ? AND ${videoOpenSql("player_videos")}`).bind(id).first<{ status: VideoStatus; label_state: LabelState | null }>();
  if (!row) throw new VideoError("Video not found.", 404);
  if (row.label_state !== "suggested" || row.status === "done") throw new VideoError(LABEL_DECIDED, 409);
  const result = await database.prepare("UPDATE player_videos SET label_state = ?, label_decided_by = ?, label_decided_at = ?, updated_at = ? WHERE id = ? AND label_state = 'suggested' AND status <> 'done'")
    .bind(decision === "approve" ? "approved" : "declined", actor.id, now, now, id).run();
  if ((result.meta.changes ?? 0) !== 1) throw new VideoError(LABEL_DECIDED, 409);
}

/**
 * Issue #758: the approval, kept on the player's plan (the second payment date and its 3-day reminders follow it). Only this writes it, so a video approved before that release
 * never has it: on an older registration it counts only for the player's first finished video, never for new footage. The first approval stays. Only the plans of the account that
 * approved: two players can share a GHL contact. Runs in the approval's batch, only while the video is still in the status the player approved.
 */
const approvalOnPlanStatement = (database: D1Database, contactId: string, accountId: string, video: { id: string; status: string }, now: string) =>
  database.prepare(`INSERT INTO payment_plan_extras(submission_id, video_approved_at)
    SELECT s.id, ?1 FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
    WHERE s.ghl_contact_id = ?2 AND s.player_account_id = ?5 AND s.flow_version = 2
      AND EXISTS (SELECT 1 FROM player_videos v WHERE v.id = ?3 AND v.status = ?4)
      AND (EXISTS (SELECT 1 FROM payment_plan_extras x WHERE x.submission_id = s.id AND x.second_due_after_video = 1)
        OR (EXISTS (SELECT 1 FROM player_videos v WHERE v.id = ?3 AND v.is_update = 0)
          AND NOT EXISTS (SELECT 1 FROM player_videos o WHERE o.ghl_contact_id = ?2 AND o.id <> ?3 AND o.status = 'done')))
    ON CONFLICT(submission_id) DO UPDATE SET video_approved_at = COALESCE(payment_plan_extras.video_approved_at, excluded.video_approved_at)`).bind(now, contactId, video.id, video.status, accountId);

/** Steps 6 to 9 and 6 to 7 (issue #363: 6 to 9 opens the upgrade offer). The limit of 3 is in `nextStatus`; the UPDATE repeats the status and the count it read, so a double click cannot pass it. The note goes to the editor through the event log. */
/** Clips added with a revision request (plan 0096) are inserted in the same batch, only while the video is in `player_review`, before the guarded UPDATE, so a stale request stores nothing. */
export type StoredDecision = { decision: "approve" } | { decision: "revise"; note: string; clips?: (VideoClip & { fileKey: string | null; fileName?: string | null })[] };
export async function decidePlayerVideo(database: D1Database, contactId: string, actor: VideoActor, input: StoredDecision | VideoDecision, now = new Date().toISOString(), mail?: PlayerMailDeps) {
  const row = await ownRow(database, contactId);
  if (!row) throw new VideoError("Video not found.", 404);
  const { move } = checked(row, input.decision === "approve" ? "approve" : "request_revision", actor);
  const clips = input.decision === "revise" ? input.clips ?? [] : [];
  if (clips.length) {
    // One read for the status and the count, so a request that lost a race is stale (409), never over the cap (400): the cap applies only while the video can still take this decision.
    const current = await database.prepare("SELECT status, revision_count, (SELECT COUNT(*) FROM player_video_files WHERE video_id = v.id AND kind = 'clip') AS n FROM player_videos v WHERE id = ?").bind(row.id).first<{ status: VideoStatus; revision_count: number; n: number }>();
    if (!current || current.status !== row.status || current.revision_count !== row.revision_count) throw stale();
    if (current.n + clips.length > CLIPS_MAX) throw new VideoError(CLIPS_CAP, 400);
  }
  const eventId = crypto.randomUUID();
  await finish(database, [
    eventIf(database, row.id, row.status, actor, move.status, input.decision === "revise" ? input.note : null, now, undefined, null, eventId),
    // The clip IDs carry the event's ID, so the activity history counts exactly the clips this request added (`added_clips` in `listVideoActivity`).
    ...clips.map((clip, index) => fileIf(database, row.id, row.status, "clip", clip.url, now, { ...clip, fileKey: "fileKey" in clip ? (clip.fileKey as string | null) : null, fileName: "fileName" in clip ? (clip.fileName as string | null) : null }, undefined, `${eventId}:clip-${index}`)),
    ...(input.decision === "approve" ? [
      // Before the update: `finish` judges the batch by its last statement.
      approvalOnPlanStatement(database, contactId, actor.id, { id: row.id, status: row.status }, now),
      database.prepare("UPDATE player_videos SET status = ?, approved_at = ?, updated_at = ? WHERE id = ? AND status = ?").bind(move.status, now, now, row.id, row.status),
    ] : [database.prepare("UPDATE player_videos SET status = ?, revision_count = ?, updated_at = ? WHERE id = ? AND status = ? AND revision_count = ?").bind(move.status, move.revisionCount, now, row.id, row.status, row.revision_count)]),
  ]);
  await notifyVideoMove(database, row.id, move.status, actor, now, clips.length);
  // Issue #363 (R2 §5.2, decision Q3): the final video is delivered (approved, `done`), so a One Window plan gets its 3-day Two Window upgrade offer (email 23), once.
  if (move.status === "done") await upgradeOfferOnDelivery(database, mail, { videoId: row.id, eventId, contactId });
}

/** The moves a video made to reach a status, in order, for the seed: [from, to, by the editor?, note]. A seeded revision is the first one. */
type SeedStep = [VideoStatus | null, VideoStatus, boolean, string | null];
function seedPath(status: VideoStatus): SeedStep[] {
  const submitted: SeedStep[] = [[null, "uploaded", false, null]];
  if (status === "uploaded") return submitted;
  const review: SeedStep[] = [...submitted, ["uploaded", "admin_review", false, null]];
  if (status === "admin_review") return review;
  if (status === "files_missing") return [...review, ["admin_review", "files_missing", false, "Second photo is blurred."]];
  const assigned: SeedStep[] = [...review, ["admin_review", "ready_for_editing", false, null]];
  if (status === "ready_for_editing") return assigned;
  const editing: SeedStep[] = [...assigned, ["ready_for_editing", "editing", true, null]];
  if (status === "editing") return editing;
  const sent: SeedStep[] = [...editing, ["editing", "final_review", true, null]];
  if (status === "final_review") return sent;
  const passed: SeedStep[] = [...sent, ["final_review", "player_review", false, null]];
  if (status === "player_review") return passed;
  return [...passed, status === "revision" ? ["player_review", "revision", false, "Seed: please trim the intro."] : ["player_review", "done", false, null]];
}

/**
 * SQL for the local seed command (`scripts/video-seed.ts`): one video in each given status, with the files and editor that status implies. Links point nowhere real.
 * The event log holds every move that status implies, two minutes apart and ending now, so the activity history of plan 0089 has rows to show; the editor is the actor of the editor's moves, the seed of the rest.
 */
export function seedVideoSql(options: { statuses: readonly VideoStatus[]; editorId?: string; playerName?: string; suffix: string; contactId?: string; revisions?: number }): string {
  const quote = (value: string | number | null) => (value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`);
  const nowMs = Date.now(), now = new Date(nowMs).toISOString(), { editorId = null, playerName = "Seed Player" } = options;
  const statements = options.statuses.map(status => {
    const stage = VIDEO_STATUSES.indexOf(status), id = `seed-${options.suffix}-${status}`, assigned = stage >= VIDEO_STATUSES.indexOf("ready_for_editing");
    const reviewed = status === "player_review" || status === "revision" || status === "done";
    const hasFinal = status === "final_review" || reviewed;
    // Issue #699: a video that went to Final Check carries the editor's 5 items, added when it was sent (so the final video of a seeded Revision is already sent: a revision needs a new one).
    const items: [string, string][] = hasFinal ? [["final", "final.mp4"], ["capcut", "capcut-project"], ["ig_reel", "reel.mp4"], ["ig_thumbnail", "thumbnail.png"], ["yt_cover", "cover.png"]] : [];
    const files: [string, string][] = [["photo", "photo-1.jpg"], ["photo", "photo-2.jpg"], ["clip", "clip-1.mp4"], ...items];
    const path = seedPath(status), at = (index: number) => new Date(nowMs - (path.length - 1 - index) * 120_000).toISOString();
    const assignedAt = at(path.findIndex(step => step[1] === "ready_for_editing")), sentAt = at(Math.max(0, path.findIndex(step => step[1] === "final_review")));
    return [
      `INSERT INTO player_videos (id, ghl_contact_id, player_name, status, assigned_editor_id, assigned_at, on_screen_label, clip_note, missing_files_note, revision_count, review_sent_at, approved_at, created_at, updated_at) VALUES (${[
        id, options.contactId ?? `seed-${options.suffix}-${status}`, `${playerName} (${status})`, status, assigned ? editorId : null, assigned && editorId ? assignedAt : null, "Header goal", "Jersey 9, blue", status === "files_missing" ? "Second photo is blurred." : null,
        options.revisions ?? (status === "revision" ? 1 : 0), reviewed ? now : null, status === "done" ? now : null, now, now,
      ].map(quote).join(", ")})`,
      ...files.map(([kind, name], index) => `INSERT INTO player_video_files (id, video_id, kind, url, created_at) VALUES (${[`${id}-${index}`, id, kind, `https://example.com/seed/${name}`, items.some(item => item[0] === kind) ? sentAt : now].map(quote).join(", ")})`),
      ...path.map(([from, to, byEditor, note], index) => `INSERT INTO player_video_events (id, video_id, actor_id, from_status, to_status, note, created_at) VALUES (${[`${id}-e${index}`, id, byEditor && editorId ? editorId : "seed", from, to, note, at(index)].map(quote).join(", ")})`),
    ].join(";\n");
  });
  return statements.join(";\n");
}
/** Removes only what the seed command made. */
export const CLEAR_SEED_SQL = "DELETE FROM player_videos WHERE id LIKE 'seed-%'";

const quoted = (value: string) => `'${value.replaceAll("'", "''")}'`;
const localPlayerId = (email: string) => `local-player-${email}`;
/** SQL for `scripts/video-player.ts`: a throwaway player and the approved submission that links it to a contact, as `resolveOwnContact` reads it. The password goes through `setPasswordSql` (plan 0081); running it again replaces it. */
export function localPlayerSql(input: { email: string; name: string; contactId: string; passwordHash: string; now: string }): string {
  const id = localPlayerId(input.email), [first, ...last] = input.name.split(" ");
  const answers = JSON.stringify({ firstName: first, lastName: last.join(" ") });
  return [
    `INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES (${quoted(id)}, ${quoted(input.name)}, ${quoted(input.email)}, 1, 'player', 'active', 0, 0) ON CONFLICT(id) DO UPDATE SET name = excluded.name`,
    setPasswordSql(id, input.passwordHash, `local-video:${id}`, input.now).replace(/;$/, ""),
    `INSERT OR REPLACE INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email, ghl_contact_id, answers_json, files_json, status, player_account_id) VALUES (${quoted(`s-${id}`)}, ${quoted(input.now)}, ${quoted(input.now)}, ${quoted(input.now)}, ${quoted(input.email)}, ${quoted(input.contactId)}, ${quoted(answers)}, '[]', 'approved', ${quoted(id)})`,
  ].join(";\n");
}
/** Removes only what `localPlayerSql` made, and that contact's videos. */
export function clearLocalPlayerSql(email: string, contactId: string): string {
  const id = localPlayerId(email);
  return [`DELETE FROM player_videos WHERE ghl_contact_id = ${quoted(contactId)}`, `DELETE FROM onboarding_submissions WHERE id = ${quoted(`s-${id}`)}`, `DELETE FROM account WHERE id = ${quoted(id)}`].join(";\n");
}
