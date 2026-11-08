import { cvReviewFile } from "@/lib/cv";
import { CAPCUT_STATUSES, MAX_REVISIONS, PLAYER_EDITABLE, VIDEO_STATUSES, finalLinkVisible, nextStatus } from "@/lib/video";
import type { AdminVideo, EditorVideo, PlayerVideo, VideoAction, VideoActor, VideoDecision, VideoEditor, VideoRefusal, VideoStatus, VideoSubmission, VideoSummary } from "@/lib/video";
import { setPasswordSql } from "./credentials";

/**
 * D1 side of the Video Highlights workflow (plan 0076). No GHL call and no mail anywhere in this file.
 * Every write is one batch that is conditional on the status the rules saw: the event and file rows go first, each `INSERT ... SELECT` from the video only if it is still in that status,
 * and the UPDATE comes last and is what the loser of a race sees change nothing. So a double click or a race writes nothing and answers 409.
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
  missing_files_note: string | null; revision_count: number; editor_name: string | null; latest_note: string | null; cv_url: string | null; cv_approved: number;
};
type FileRow = { video_id: string; kind: "photo" | "clip" | "final" | "capcut"; url: string };

/**
 * The note of the last real move into the current status: why it was returned or missing. A CapCut save has the same from and to status, so it does not count.
 * An approved CV in `player_cvs` (plan 0075) wins over `cv_url`, the copy of GHL's link: that workflow writes nothing to GHL, so its CV would otherwise read "No CV". Editors never get either.
 */
const BOARD_COLUMNS = `v.id, v.ghl_contact_id, v.player_name, v.status, v.assigned_editor_id, v.assigned_at, v.on_screen_label, v.clip_note, v.missing_files_note, v.revision_count, v.cv_url, e.name AS editor_name,
  EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = v.ghl_contact_id AND c.status = 'approved') AS cv_approved,
  (SELECT n.note FROM player_video_events n WHERE n.video_id = v.id AND n.to_status = v.status AND n.from_status IS NOT n.to_status ORDER BY n.created_at DESC, n.rowid DESC LIMIT 1) AS latest_note`;
const FROM_BOARD = "FROM player_videos v LEFT JOIN account e ON e.id = v.assigned_editor_id";
const NEWEST_FIRST = "ORDER BY v.updated_at DESC, v.rowid DESC";

function toCards(rows: readonly VideoRow[], files: readonly FileRow[]): AdminVideo[] {
  const byVideo = new Map<string, FileRow[]>();
  for (const file of files) byVideo.set(file.video_id, [...(byVideo.get(file.video_id) ?? []), file]);
  return rows.map(row => {
    const own = byVideo.get(row.id) ?? [], urls = (kind: FileRow["kind"]) => own.filter(file => file.kind === kind).map(file => file.url);
    return {
      id: row.id, contactId: row.ghl_contact_id, playerName: row.player_name, status: row.status, editorName: row.editor_name, assignedAt: row.assigned_at, cvUrl: row.cv_approved ? cvReviewFile(row.ghl_contact_id) : row.cv_url ?? "",
      onScreenLabel: row.on_screen_label, clipNote: row.clip_note, missingFilesNote: row.missing_files_note, revisionCount: row.revision_count, latestNote: row.latest_note,
      photos: urls("photo"), clips: urls("clip"), finalUrl: urls("final").at(-1) ?? "", capcutUrl: urls("capcut").at(-1) ?? "",
    };
  });
}

/** Every video, for the admin board. */
export async function listAdminVideos(database: D1Database): Promise<AdminVideo[]> {
  const [rows, files] = await Promise.all([
    database.prepare(`SELECT ${BOARD_COLUMNS} ${FROM_BOARD} ${NEWEST_FIRST}`).all<VideoRow>(),
    database.prepare("SELECT video_id, kind, url FROM player_video_files ORDER BY created_at, rowid").all<FileRow>(),
  ]);
  return toCards(rows.results, files.results);
}

/** The editor board: an editor's own assigned videos; for an admin every assigned video. The contact ID and the admin's note to the player are left out here, on the server. */
export async function listEditingVideos(database: D1Database, actor: VideoActor): Promise<EditorVideo[]> {
  const own = actor.kind === "admin" ? "v.assigned_editor_id IS NOT NULL" : "v.assigned_editor_id = ?1";
  const bind = <T extends D1PreparedStatement>(statement: T) => (actor.kind === "admin" ? statement : statement.bind(actor.id));
  const [rows, files] = await Promise.all([
    bind(database.prepare(`SELECT ${BOARD_COLUMNS} ${FROM_BOARD} WHERE ${own} ${NEWEST_FIRST}`)).all<VideoRow>(),
    bind(database.prepare(`SELECT f.video_id, f.kind, f.url FROM player_video_files f JOIN player_videos v ON v.id = f.video_id WHERE ${own} ORDER BY f.created_at, f.rowid`)).all<FileRow>(),
  ]);
  return toCards(rows.results, files.results).map(card => ({
    id: card.id, playerName: card.playerName, status: card.status, editorName: card.editorName, assignedAt: card.assignedAt, onScreenLabel: card.onScreenLabel, clipNote: card.clipNote,
    revisionCount: card.revisionCount, latestNote: card.status === "files_missing" ? null : card.latestNote, photos: card.photos, clips: card.clips, finalUrl: card.finalUrl, capcutUrl: card.capcutUrl,
  }));
}

/** Who can be assigned: active staff holding the Highlight Editors hub. */
export async function listEditors(database: D1Database): Promise<VideoEditor[]> {
  return (await database.prepare("SELECT a.id, a.name FROM account a JOIN user_hub_access h ON h.user_id = a.id AND h.hub = 'highlight_editors' WHERE a.role = 'staff' AND a.status = 'active' ORDER BY a.name COLLATE NOCASE, a.id").all<VideoEditor>()).results;
}

/** The newest video of a contact, for the Assets tab of Player Detail. Read only. */
export async function videoSummary(database: D1Database, contactId: string): Promise<VideoSummary | null> {
  const row = await database.prepare("SELECT id, status FROM player_videos WHERE ghl_contact_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(contactId).first<{ id: string; status: VideoStatus }>();
  if (!row) return null;
  const final = await database.prepare("SELECT url FROM player_video_files WHERE video_id = ? AND kind = 'final' ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(row.id).first<{ url: string }>();
  return { status: row.status, finalUrl: final?.url ?? "" };
}

/** The final link of the contact's newest video in `done`, or "" without one. Read only: the portal writes no link to GHL until PR C. */
export async function doneVideoLink(database: D1Database, contactId: string) {
  const row = await database.prepare(`SELECT f.url FROM player_video_files f JOIN player_videos v ON v.id = f.video_id
    WHERE v.ghl_contact_id = ? AND v.status = 'done' AND f.kind = 'final' ORDER BY v.created_at DESC, v.rowid DESC, f.created_at DESC, f.rowid DESC LIMIT 1`).bind(contactId).first<{ url: string }>();
  return row?.url ?? "";
}

type StoredState = { status: VideoStatus; revision_count: number; assigned_editor_id: string | null };
const readState = (database: D1Database, id: string) => database.prepare("SELECT status, revision_count, assigned_editor_id FROM player_videos WHERE id = ?").bind(id).first<StoredState>();

function checked(state: StoredState | null, action: VideoAction, actor: VideoActor) {
  if (!state) throw new VideoError("Video not found.", 404);
  const move = nextStatus({ status: state.status, revisionCount: state.revision_count, assignedEditorId: state.assigned_editor_id }, action, actor);
  if (!move.ok) { const [message, status] = REFUSALS[move.reason]; throw new VideoError(message, status); }
  return { state, move };
}

const eventIf = (database: D1Database, id: string, from: VideoStatus, actor: VideoActor, to: VideoStatus, note: string | null, now: string) =>
  database.prepare("INSERT INTO player_video_events (id, video_id, actor_id, from_status, to_status, note, created_at) SELECT ?, id, ?, status, ?, ?, ? FROM player_videos WHERE id = ? AND status = ?").bind(crypto.randomUUID(), actor.id, to, note, now, id, from);
const fileIf = (database: D1Database, id: string, from: VideoStatus, kind: FileRow["kind"], url: string, now: string) =>
  database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, created_at) SELECT ?, id, ?, ?, ? FROM player_videos WHERE id = ? AND status = ?").bind(crypto.randomUUID(), kind, url, now, id, from);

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
}

/** Step 3: assigning passes the review. Only active staff with the Highlight Editors hub; the check is repeated inside the write, so an editor who just lost the hub is refused too. */
export async function assignEditor(database: D1Database, id: string, actor: VideoActor, editorId: string, now = new Date().toISOString()) {
  const { state, move } = checked(await readState(database, id), "assign", actor);
  if (!(await listEditors(database)).some(editor => editor.id === editorId)) throw new VideoError("Choose someone with Highlight Editors access.", 400);
  await finish(database, [
    eventIf(database, id, state.status, actor, move.status, null, now),
    database.prepare(`UPDATE player_videos SET status = ?, assigned_editor_id = ?, assigned_at = ?, missing_files_note = NULL, updated_at = ? WHERE id = ? AND status = ?
      AND EXISTS (SELECT 1 FROM account a JOIN user_hub_access h ON h.user_id = a.id AND h.hub = 'highlight_editors' WHERE a.id = ? AND a.role = 'staff' AND a.status = 'active')`).bind(move.status, editorId, now, now, id, state.status, editorId),
  ]);
}

/** Step 5a: an admin passes the video to the player, which restarts the 3-day clock, or returns it to the editor with a note. */
export async function finalCheck(database: D1Database, id: string, actor: VideoActor, input: { decision: "pass" } | { decision: "return"; note: string }, now = new Date().toISOString()) {
  const action = input.decision === "pass" ? "pass_check" : "return_check";
  const { state, move } = checked(await readState(database, id), action, actor);
  await finish(database, [
    eventIf(database, id, state.status, actor, move.status, input.decision === "return" ? input.note : null, now),
    input.decision === "pass"
      ? database.prepare("UPDATE player_videos SET status = ?, review_sent_at = ?, updated_at = ? WHERE id = ? AND status = ?").bind(move.status, now, now, id, state.status)
      : database.prepare("UPDATE player_videos SET status = ?, updated_at = ? WHERE id = ? AND status = ?").bind(move.status, now, id, state.status),
  ]);
}

/** Step 5: the editor starts. */
export async function startEditing(database: D1Database, id: string, actor: VideoActor, now = new Date().toISOString()) {
  const { state, move } = checked(await readState(database, id), "start", actor);
  await finish(database, [
    eventIf(database, id, state.status, actor, move.status, null, now),
    database.prepare("UPDATE player_videos SET status = ?, updated_at = ? WHERE id = ? AND status = ?").bind(move.status, now, id, state.status),
  ]);
}

/** Steps 5 and 8: a final link sends the video to Final Check, for first and revised videos alike (decision 2). */
export async function submitFinal(database: D1Database, id: string, actor: VideoActor, input: { finalUrl: string; capcutUrl?: string }, now = new Date().toISOString()) {
  const { state, move } = checked(await readState(database, id), "submit_final", actor);
  await finish(database, [
    eventIf(database, id, state.status, actor, move.status, null, now),
    fileIf(database, id, state.status, "final", input.finalUrl, now),
    ...(input.capcutUrl ? [fileIf(database, id, state.status, "capcut", input.capcutUrl, now)] : []),
    database.prepare("UPDATE player_videos SET status = ?, updated_at = ? WHERE id = ? AND status = ?").bind(move.status, now, id, state.status),
  ]);
}

/** A CapCut link on its own: no move, kept for later revisions. Only the assigned editor or an admin, and only while the video is being worked on. */
export async function saveCapcut(database: D1Database, id: string, actor: VideoActor, url: string, now = new Date().toISOString()) {
  const state = await readState(database, id);
  if (!state || (actor.kind !== "admin" && state.assigned_editor_id !== actor.id)) throw new VideoError("Video not found.", 404);
  if (!CAPCUT_STATUSES.includes(state.status)) throw stale();
  await finish(database, [
    eventIf(database, id, state.status, actor, state.status, "CapCut link saved", now),
    fileIf(database, id, state.status, "capcut", url, now),
    database.prepare("UPDATE player_videos SET updated_at = ? WHERE id = ? AND status = ?").bind(now, id, state.status),
  ]);
}

/**
 * The player's side (PR B). The contact always comes from `resolveOwnContact`, so no ID from a request reaches these. An open video comes before a finished one;
 * there is only ever one of each in a real run, because a finished video also blocks a new submission.
 */
type OwnRow = { id: string; status: VideoStatus; revision_count: number; assigned_editor_id: string | null; on_screen_label: string; clip_note: string; missing_files_note: string | null };
const ownRow = (database: D1Database, contactId: string) =>
  database.prepare("SELECT id, status, revision_count, assigned_editor_id, on_screen_label, clip_note, missing_files_note FROM player_videos WHERE ghl_contact_id = ? ORDER BY status = 'done', created_at DESC, rowid DESC LIMIT 1").bind(contactId).first<OwnRow>();

/** A player's own video in the words of `PlayerVideo`, or null without one. The missing-files note shows only while it is the reason for the status, and the final link only once it passed the admin's check. */
export async function readPlayerVideo(database: D1Database, contactId: string): Promise<PlayerVideo | null> {
  const row = await ownRow(database, contactId);
  if (!row) return null;
  const { results } = await database.prepare("SELECT kind, url FROM player_video_files WHERE video_id = ? AND kind IN ('photo','clip','final') ORDER BY created_at, rowid").bind(row.id).all<Omit<FileRow, "video_id">>();
  const urls = (kind: FileRow["kind"]) => results.filter(file => file.kind === kind).map(file => file.url);
  return {
    status: row.status, onScreenLabel: row.on_screen_label, clipNote: row.clip_note, missingFilesNote: row.status === "files_missing" ? row.missing_files_note : null,
    revisionsLeft: Math.max(0, MAX_REVISIONS - row.revision_count), photos: urls("photo"), clips: urls("clip"), finalUrl: finalLinkVisible(row.status) ? urls("final").at(-1) ?? "" : "",
  };
}

const COMPLETE = "Your highlight video is already complete.";
/** A row of the event log with a from status of its own: the `uploaded` stop of a submission is logged, but the row only moves once, in the UPDATE that ends the batch. */
const stepIf = (database: D1Database, id: string, current: VideoStatus, actor: VideoActor, from: VideoStatus | null, to: VideoStatus, now: string) =>
  database.prepare("INSERT INTO player_video_events (id, video_id, actor_id, from_status, to_status, note, created_at) SELECT ?, id, ?, ?, ?, NULL, ? FROM player_videos WHERE id = ? AND status = ?").bind(crypto.randomUUID(), actor.id, from, to, now, id, current);

/**
 * Steps 1, 2 and 2b. A submission goes straight on to Review, because `uploaded` has no button for anyone: the admin's actions start at `admin_review` (acceptance 14 and 16). Both steps are in the event log.
 * Sending links again replaces the photos and clips and clears the note. A GHL video link (decision 5), a video in progress or a finished one refuses, and the insert repeats that check, so a race cannot make two.
 */
export async function submitPlayerVideo(database: D1Database, player: { contactId: string; name: string; cvUrl: string; videoUrl: string }, actor: VideoActor, input: VideoSubmission, now = new Date().toISOString()) {
  const row = await ownRow(database, player.contactId);
  if (row && !PLAYER_EDITABLE.includes(row.status)) throw new VideoError(row.status === "done" ? COMPLETE : "You already have a video in progress.", 409);
  if (!row && player.videoUrl) throw new VideoError(COMPLETE, 409);
  const links = (id: string, current: VideoStatus) => [...input.photos.map(url => fileIf(database, id, current, "photo", url, now)), ...input.clips.map(url => fileIf(database, id, current, "clip", url, now))];
  const cv = player.cvUrl || null;
  if (!row) {
    const { move } = checked({ status: "uploaded", revision_count: 0, assigned_editor_id: null }, "submit", actor), id = crypto.randomUUID();
    const results = await database.batch([
      database.prepare(`INSERT INTO player_videos (id, ghl_contact_id, player_name, status, on_screen_label, clip_note, cv_url, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM player_videos WHERE ghl_contact_id = ?)`).bind(id, player.contactId, player.name, move.status, input.onScreenLabel, input.clipNote, cv, now, now, player.contactId),
      stepIf(database, id, move.status, actor, null, "uploaded", now),
      stepIf(database, id, move.status, actor, "uploaded", move.status, now),
      ...links(id, move.status),
    ]);
    if ((results[0]?.meta.changes ?? 0) !== 1) throw new VideoError("You already have a video in progress.", 409);
    return;
  }
  const first = row.status === "files_missing" ? checked(row, "correct", actor).move : null;
  const { move } = checked({ ...row, status: first ? first.status : row.status }, "submit", actor);
  await finish(database, [
    ...(first ? [stepIf(database, row.id, row.status, actor, row.status, first.status, now)] : []),
    stepIf(database, row.id, row.status, actor, "uploaded", move.status, now),
    database.prepare("DELETE FROM player_video_files WHERE video_id = ? AND kind IN ('photo','clip') AND EXISTS (SELECT 1 FROM player_videos WHERE id = ? AND status = ?)").bind(row.id, row.id, row.status),
    ...links(row.id, row.status),
    database.prepare("UPDATE player_videos SET status = ?, on_screen_label = ?, clip_note = ?, cv_url = ?, missing_files_note = NULL, updated_at = ? WHERE id = ? AND status = ?").bind(move.status, input.onScreenLabel, input.clipNote, cv, now, row.id, row.status),
  ]);
}

/** Steps 6 to 9 and 6 to 7. The limit of 3 is in `nextStatus`; the UPDATE repeats the status and the count it read, so a double click cannot pass it. The note goes to the editor through the event log. */
export async function decidePlayerVideo(database: D1Database, contactId: string, actor: VideoActor, input: VideoDecision, now = new Date().toISOString()) {
  const row = await ownRow(database, contactId);
  if (!row) throw new VideoError("Video not found.", 404);
  const { move } = checked(row, input.decision === "approve" ? "approve" : "request_revision", actor);
  await finish(database, [
    eventIf(database, row.id, row.status, actor, move.status, input.decision === "revise" ? input.note : null, now),
    input.decision === "approve"
      ? database.prepare("UPDATE player_videos SET status = ?, approved_at = ?, updated_at = ? WHERE id = ? AND status = ?").bind(move.status, now, now, row.id, row.status)
      : database.prepare("UPDATE player_videos SET status = ?, revision_count = ?, updated_at = ? WHERE id = ? AND status = ? AND revision_count = ?").bind(move.status, move.revisionCount, now, row.id, row.status, row.revision_count),
  ]);
}

/** SQL for the local seed command (`scripts/video-seed.ts`): one video in each given status, with the files and editor that status implies. Links point nowhere real. */
export function seedVideoSql(options: { statuses: readonly VideoStatus[]; editorId?: string; playerName?: string; suffix: string; contactId?: string; revisions?: number }): string {
  const quote = (value: string | number | null) => (value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`);
  const now = new Date().toISOString(), { editorId = null, playerName = "Seed Player" } = options;
  const statements = options.statuses.map(status => {
    const stage = VIDEO_STATUSES.indexOf(status), id = `seed-${options.suffix}-${status}`, assigned = stage >= VIDEO_STATUSES.indexOf("ready_for_editing");
    const reviewed = status === "player_review" || status === "revision" || status === "done";
    const hasFinal = status === "final_review" || reviewed;
    const files: [string, string][] = [["photo", "photo-1.jpg"], ["photo", "photo-2.jpg"], ["clip", "clip-1.mp4"], ...(hasFinal ? [["final", "final.mp4"] as [string, string]] : [])];
    return [
      `INSERT INTO player_videos (id, ghl_contact_id, player_name, status, assigned_editor_id, assigned_at, on_screen_label, clip_note, missing_files_note, revision_count, review_sent_at, approved_at, created_at, updated_at) VALUES (${[
        id, options.contactId ?? `seed-${options.suffix}-${status}`, `${playerName} (${status})`, status, assigned ? editorId : null, assigned && editorId ? now : null, "Header goal", "Jersey 9, blue", status === "files_missing" ? "Second photo is blurred." : null,
        options.revisions ?? (status === "revision" ? 1 : 0), reviewed ? now : null, status === "done" ? now : null, now, now,
      ].map(quote).join(", ")})`,
      ...files.map(([kind, name], index) => `INSERT INTO player_video_files (id, video_id, kind, url, created_at) VALUES (${[`${id}-${index}`, id, kind, `https://example.com/seed/${name}`, now].map(quote).join(", ")})`),
      `INSERT INTO player_video_events (id, video_id, actor_id, from_status, to_status, note, created_at) VALUES (${[`${id}-seed`, id, "seed", null, status, status === "revision" ? "Seed: please trim the intro." : null, now].map(quote).join(", ")})`,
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
    `INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES (${quoted(id)}, ${quoted(input.name)}, ${quoted(input.email)}, 1, 'player', 'active', 0, 0) ON CONFLICT(id) DO NOTHING`,
    setPasswordSql(id, input.passwordHash, `local-video:${id}`, input.now).replace(/;$/, ""),
    `INSERT OR REPLACE INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email, ghl_contact_id, answers_json, files_json, status, player_account_id) VALUES (${quoted(`s-${id}`)}, ${quoted(input.now)}, ${quoted(input.now)}, ${quoted(input.now)}, ${quoted(input.email)}, ${quoted(input.contactId)}, ${quoted(answers)}, '[]', 'approved', ${quoted(id)})`,
  ].join(";\n");
}
/** Removes only what `localPlayerSql` made, and that contact's videos. */
export function clearLocalPlayerSql(email: string, contactId: string): string {
  const id = localPlayerId(email);
  return [`DELETE FROM player_videos WHERE ghl_contact_id = ${quoted(contactId)}`, `DELETE FROM onboarding_submissions WHERE id = ${quoted(`s-${id}`)}`, `DELETE FROM account WHERE id = ${quoted(id)}`].join(";\n");
}
