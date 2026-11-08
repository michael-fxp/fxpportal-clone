import { CAPCUT_STATUSES, VIDEO_STATUSES, nextStatus } from "@/lib/video";
import type { AdminVideo, EditorVideo, VideoAction, VideoActor, VideoEditor, VideoRefusal, VideoStatus, VideoSummary } from "@/lib/video";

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
  missing_files_note: string | null; revision_count: number; editor_name: string | null; latest_note: string | null;
};
type FileRow = { video_id: string; kind: "photo" | "clip" | "final" | "capcut"; url: string };

/** The note of the last real move into the current status: why it was returned or missing. A CapCut save has the same from and to status, so it does not count. */
const BOARD_COLUMNS = `v.id, v.ghl_contact_id, v.player_name, v.status, v.assigned_editor_id, v.assigned_at, v.on_screen_label, v.clip_note, v.missing_files_note, v.revision_count, e.name AS editor_name,
  (SELECT n.note FROM player_video_events n WHERE n.video_id = v.id AND n.to_status = v.status AND n.from_status IS NOT n.to_status ORDER BY n.created_at DESC, n.rowid DESC LIMIT 1) AS latest_note`;
const FROM_BOARD = "FROM player_videos v LEFT JOIN account e ON e.id = v.assigned_editor_id";
const NEWEST_FIRST = "ORDER BY v.updated_at DESC, v.rowid DESC";

function toCards(rows: readonly VideoRow[], files: readonly FileRow[]): AdminVideo[] {
  const byVideo = new Map<string, FileRow[]>();
  for (const file of files) byVideo.set(file.video_id, [...(byVideo.get(file.video_id) ?? []), file]);
  return rows.map(row => {
    const own = byVideo.get(row.id) ?? [], urls = (kind: FileRow["kind"]) => own.filter(file => file.kind === kind).map(file => file.url);
    return {
      id: row.id, contactId: row.ghl_contact_id, playerName: row.player_name, status: row.status, editorName: row.editor_name, assignedAt: row.assigned_at,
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

/** Step 2b: the admin's note is kept on the video, for the player's card in PR B. The email comes with PR C. */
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

/** SQL for the local seed command (`scripts/video-seed.ts`): one video in each given status, with the files and editor that status implies. Links point nowhere real. */
export function seedVideoSql(options: { statuses: readonly VideoStatus[]; editorId?: string; playerName?: string; suffix: string }): string {
  const quote = (value: string | number | null) => (value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`);
  const now = new Date().toISOString(), { editorId = null, playerName = "Seed Player" } = options;
  const statements = options.statuses.map(status => {
    const stage = VIDEO_STATUSES.indexOf(status), id = `seed-${options.suffix}-${status}`, assigned = stage >= VIDEO_STATUSES.indexOf("ready_for_editing");
    const reviewed = status === "player_review" || status === "revision" || status === "done";
    const hasFinal = status === "final_review" || reviewed;
    const files: [string, string][] = [["photo", "photo-1.jpg"], ["photo", "photo-2.jpg"], ["clip", "clip-1.mp4"], ...(hasFinal ? [["final", "final.mp4"] as [string, string]] : [])];
    return [
      `INSERT INTO player_videos (id, ghl_contact_id, player_name, status, assigned_editor_id, assigned_at, on_screen_label, clip_note, missing_files_note, revision_count, review_sent_at, approved_at, created_at, updated_at) VALUES (${[
        id, `seed-${options.suffix}-${status}`, `${playerName} (${status})`, status, assigned ? editorId : null, assigned && editorId ? now : null, "Header goal", "Jersey 9, blue", status === "files_missing" ? "Second photo is blurred." : null,
        status === "revision" ? 1 : 0, reviewed ? now : null, status === "done" ? now : null, now, now,
      ].map(quote).join(", ")})`,
      ...files.map(([kind, name], index) => `INSERT INTO player_video_files (id, video_id, kind, url, created_at) VALUES (${[`${id}-${index}`, id, kind, `https://example.com/seed/${name}`, now].map(quote).join(", ")})`),
      `INSERT INTO player_video_events (id, video_id, actor_id, from_status, to_status, note, created_at) VALUES (${[`${id}-seed`, id, "seed", null, status, status === "revision" ? "Seed: please trim the intro." : null, now].map(quote).join(", ")})`,
    ].join(";\n");
  });
  return statements.join(";\n");
}
/** Removes only what the seed command made. */
export const CLEAR_SEED_SQL = "DELETE FROM player_videos WHERE id LIKE 'seed-%'";
