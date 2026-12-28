import { PLAYER_ONLY_NOTICE_KINDS } from "@/lib/portal-context";
import { LINK_BASELINE, guardianNoticeReadStatements } from "./guardian-reads";
import { clipCount, type VideoActor, type VideoStatus } from "@/lib/video";
import { can } from "@/lib/permissions";
import { footageOpenSql, unfundedAtSql, videoOpenSql } from "./held-players";

/**
 * In-app notifications (issue #89). One row per recipient; an account only ever reads and marks its own rows, by the session's account ID.
 * Video Highlights moves write them through `notifyVideoMove`, after the move's own batch and best effort: a failure is logged and never fails the move.
 */
export type Notice = { id: string; kind: string; title: string; body: string | null; href: string | null; createdAt: string; readAt: string | null };
export type NoticeList = { unread: number; items: Notice[]; /** Issue #139: the account's "Play a sound" setting. */ sound: boolean };

export const NOTICE_LIMIT = 50;
export const PLAYER_VIDEO_HREF = "/player/home?step=video";
export const ADMIN_VIDEO_HREF = "/video";
export const EDITOR_VIDEO_HREF = "/video/editing";
/** Issue #139: admin and editor links open the video's modal on their board (`?video=`); the player's link is the Home wizard's Video step. */
export const videoHref = (base: string, videoId: string) => `${base}?video=${encodeURIComponent(videoId)}`;

/** Signed-in players, admins and highlight editors (staff with the Highlight Editors hub, plan 0094) get notifications; other roles have none yet. */
export const canUseNotifications = (user: { role: string; status?: string; mustChangePassword?: boolean | null; hubs?: readonly string[] | null }) =>
  user.status === "active" && !user.mustChangePassword && can(user, "notifications.view");

/** `editor` is the video's assigned editor at the time of the move (plan 0094). */
type Audience = "player" | "admins" | "editor";
type VideoNotice = { audience: Audience; kind: string; title: string; body: string };

/** Who hears of a move into `to`, by `actor`. `{player}` is replaced by the video's player name. The actor is left out later, in SQL. */
/** `addedClips`: clips the player added with a revision request (plan 0096), named in the admin and editor notices. */
export function videoNotices(to: VideoStatus, actor: VideoActor, addedClips = 0): VideoNotice[] {
  const added = addedClips ? ` ${clipCount(addedClips).replace("clip", "new clip")} added.` : "";
  switch (to) {
    case "admin_review": return [{ audience: "admins", kind: "video_submitted", title: "New footage from {player}", body: "Footage is waiting for review." }];
    case "files_missing": return [{ audience: "player", kind: "video_files_missing", title: "Some files are missing", body: "Open your video to see what needs replacing." }];
    case "player_review": return [{ audience: "player", kind: "video_ready", title: "Your video is ready for review", body: "Approve it or ask for changes." }];
    case "revision": return [
      { audience: "player", kind: "video_revision", title: "Your revision has started", body: "Your video is back with the editor." },
      ...(actor.kind === "player" ? [
        { audience: "admins" as const, kind: "video_revision_requested", title: "{player} asked for a revision", body: `The video is back with the editor.${added}` },
        { audience: "editor" as const, kind: "video_revision_editor", title: "{player} asked for changes", body: `The video is back with you for a revision.${added}` },
      ] : []),
    ];
    case "final_review": return [{ audience: "admins", kind: "video_final_check", title: "Final video from {player}", body: "The editor sent the final video for the final check." }];
    case "done": return [
      { audience: "player", kind: "video_done", title: "Your video is done", body: "Your highlight video is complete." },
      { audience: "admins", kind: "video_approved", title: "{player} approved their video", body: "The video is done." },
    ];
    default: return [];
  }
}

/**
 * The player accounts whose current contact is the video's (sol-loop S1): the same precedence as `ownContactId` in own-contact.ts, the contact of the account's newest
 * submission, else its stored login link. An account later moved to another contact is not told about its old contact's video.
 */
const PLAYER_RECIPIENTS = `a.role = 'player' AND coalesce(
  (SELECT s.ghl_contact_id FROM onboarding_submissions s WHERE s.player_account_id = a.id ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1),
  (SELECT c.contact_id FROM player_account_contacts c WHERE c.account_id = a.id)) = v.ghl_contact_id`;

const RECIPIENTS: Record<Audience, string> = { player: PLAYER_RECIPIENTS, admins: "a.role = 'admin'", editor: "a.id = v.assigned_editor_id" };
const HREFS: Record<Audience, (videoId: string) => string> = { player: () => PLAYER_VIDEO_HREF, admins: id => videoHref(ADMIN_VIDEO_HREF, id), editor: id => videoHref(EDITOR_VIDEO_HREF, id) };

/** Issue #819: when the footage of `v` was last sent. Only a send moves a video into the footage check, so a label decision or any other change of the row is not a new send. */
const SENT_AT = "COALESCE((SELECT MAX(sent.created_at) FROM player_video_events sent WHERE sent.video_id = v.id AND sent.to_status = 'admin_review' AND sent.from_status IS NOT 'admin_review'), v.created_at)";
/** Issue #819: this account was already told of the newest send, so the send and the funds confirmation, in any order, alert once. */
const alreadyTold = (kind: string, href: string) => `EXISTS (SELECT 1 FROM notifications told WHERE told.account_id = a.id AND told.kind = ${kind} AND told.href = ${href} AND told.created_at >= ${SENT_AT})`;

/**
 * The inserts for one move: one statement per audience, every recipient in one `INSERT ... SELECT`, never the actor. Issue #819: staff hear nothing of footage while the player's
 * first funds are not confirmed; `fundsReceivedVideoNotice` tells the admins then.
 */
export function videoNoticeStatements(database: D1Database, videoId: string, to: VideoStatus, actor: VideoActor, now: string, addedClips = 0): D1PreparedStatement[] {
  return videoNotices(to, actor, addedClips).map(notice => database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
    SELECT lower(hex(randomblob(16))), a.id, ?1, replace(?2, '{player}', v.player_name), ?3, ?4, ?5 FROM player_videos v JOIN account a ON a.status = 'active' AND a.id <> ?6
    WHERE v.id = ?7 AND ${RECIPIENTS[notice.audience]}${notice.audience === "player" ? "" : ` AND ${videoOpenSql("v")}`}${to === "admin_review" ? ` AND NOT ${alreadyTold("?1", "?4")}` : ""}`)
    .bind(notice.kind, notice.title, notice.body, HREFS[notice.audience](videoId), now, actor.id, videoId));
}

/** The contacts of registration `s`: its own and its account's. */
const ofRegistration = (column: string) => `(${column} = s.ghl_contact_id OR ${column} IN (SELECT l.contact_id FROM player_account_contacts l WHERE l.account_id = s.player_account_id
  UNION SELECT c.contact_id FROM player_cvs c WHERE c.player_account_id = s.player_account_id))`;

/**
 * Issue #819: the "New footage" alert held back while the player waited for funds, for the Funds received batch of one registration (its contact's videos and its account's).
 * It runs after the status update and is read in SQL, so it writes nothing when the claim is lost.
 */
export function fundsReceivedVideoNotice(database: D1Database, submissionId: string, at: string): D1PreparedStatement {
  const [notice] = videoNotices("admin_review", { kind: "player", id: "" }), href = `'${videoHref(ADMIN_VIDEO_HREF, "")}' || v.id`;
  return database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
    SELECT lower(hex(randomblob(16))), a.id, ?1, replace(?2, '{player}', v.player_name), ?3, ${href}, max(?4, ${SENT_AT})
    FROM onboarding_submissions s JOIN player_videos v ON ${ofRegistration("v.ghl_contact_id")}
      JOIN account a ON a.status = 'active' AND ${RECIPIENTS.admins}
    WHERE s.id = ?5 AND v.status = 'admin_review' AND ${videoOpenSql("v")} AND NOT ${alreadyTold("?1", href)}`)
    .bind(notice.kind, notice.title, notice.body, at, submissionId);
}

/** Issue #822: the admins' one notice that a player has too few clips to send, once the first funds are confirmed. The portal tells nobody else, so an admin contacts the player. */
export const TOO_FEW_CLIPS_NOTICE_KIND = "too_few_clips";
export const tooFewClipsNotice = (player: string, contactId: string) =>
  ({ title: `${player || "A player"} doesn't have enough clips yet`, body: "Contact them by hand. The portal has sent them no message.", href: `/players/${encodeURIComponent(contactId)}` });

export const SHORTLIST_NOTICE_KIND = "shortlist_submitted";
export const shortlistNotice = (player: string) => ({ title: `${player || "A player"} submitted the Shortlist form`, body: "Open their answers on Player Detail." });
/**
 * Issue #819: the Shortlist form's alert held back with the footage, in the same Funds received batch. Only for a form sent under this registration, or an earlier one whose funds never came,
 * that no admin was told of, so it goes out once.
 */
export function fundsReceivedShortlistNotice(database: D1Database, submissionId: string, at: string): D1PreparedStatement {
  const href = "'/players/' || f.contact_id || '?open=shortlist#shortlist'", { title, body } = shortlistNotice("{player}");
  return database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
    SELECT lower(hex(randomblob(16))), a.id, ?1, replace(?2, '{player}', COALESCE(NULLIF(trim(p.first_name || ' ' || p.last_name), ''), NULLIF(trim(own.name), ''), 'A player')), ?3, ${href}, ?4
    FROM onboarding_submissions s JOIN shortlist_forms f ON ${ofRegistration("f.contact_id")} LEFT JOIN player_contacts p ON p.contact_id = f.contact_id LEFT JOIN account own ON own.id = f.account_id
      JOIN account a ON a.status = 'active' AND ${RECIPIENTS.admins}
    WHERE s.id = ?5 AND (f.submitted_at >= s.submitted_at OR ${unfundedAtSql("f.contact_id", "f.submitted_at")}) AND ${footageOpenSql("f.contact_id")}
      AND NOT EXISTS (SELECT 1 FROM notifications told WHERE told.kind = ?1 AND told.href = ${href})`)
    .bind(SHORTLIST_NOTICE_KIND, title, body, at, submissionId);
}

/**
 * Issue #822: the "not enough clips yet" notice held back while the player waited for funds, in the same Funds received batch: only for a mark that still stands, that staff see (a
 * highlight video link in GHL hides it) and that no admin was told of since it was made, so it goes out once.
 */
export function fundsReceivedTooFewClipsNotice(database: D1Database, submissionId: string, at: string): D1PreparedStatement {
  const { title, body } = tooFewClipsNotice("{player}", ""), href = "'/players/' || f.contact_id";
  return database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
    SELECT lower(hex(randomblob(16))), a.id, ?1, replace(?2, '{player}', COALESCE(NULLIF(trim(p.first_name || ' ' || p.last_name), ''), NULLIF(trim(own.name), ''), 'A player')), ?3, ${href}, max(?4, f.marked_at)
    FROM onboarding_submissions s JOIN player_few_clips f ON ${ofRegistration("f.contact_id")} LEFT JOIN player_contacts p ON p.contact_id = f.contact_id LEFT JOIN account own ON own.id = f.account_id
      JOIN account a ON a.status = 'active' AND ${RECIPIENTS.admins}
    WHERE s.id = ?5 AND f.cleared_at IS NULL AND ${footageOpenSql("f.contact_id")} AND COALESCE(json_extract(p.list_json, '$.videoUrl'), '') = ''
      AND NOT EXISTS (SELECT 1 FROM notifications told WHERE told.kind = ?1 AND told.href = ${href} AND told.created_at >= f.marked_at)`)
    .bind(TOO_FEW_CLIPS_NOTICE_KIND, title, body, at, submissionId);
}

/** Best effort, after the move has been written: a failure here is logged by name and never reaches the caller. */
export async function notifyVideoMove(database: D1Database, videoId: string, to: VideoStatus, actor: VideoActor, now: string, addedClips = 0) {
  try {
    const statements = videoNoticeStatements(database, videoId, to, actor, now, addedClips);
    if (statements.length) await database.batch(statements);
  } catch {
    console.error(JSON.stringify({ event: "video_notification_failed", to }));
  }
}

type NoticeRow = { id: string; kind: string; title: string; body: string | null; href: string | null; created_at: string; read_at: string | null };

/**
 * The account's own notifications, newest first, at most `limit` (capped at 50), its unread count and its sound setting, from one D1 batch (one snapshot, so badge and list agree).
 * Issue #605: a guardian reads the child's bell without the notices that point into a player-only surface (group chats). Issue #604: `guardian` is the guardian's own account id: the
 * notices are the child's, but what is read is the guardian's (`guardian_notice_reads`, never the child's `read_at`), and a notice made before the guardian was linked is not unread.
 */
export async function listNotifications(database: D1Database, accountId: string, limit = NOTICE_LIMIT, { guardian }: { guardian?: string } = {}): Promise<NoticeList> {
  const skip = guardian ? PLAYER_ONLY_NOTICE_KINDS : [], left = skip.length ? ` AND n.kind NOT IN (${skip.map(() => "?").join(", ")})` : "";
  const take = Math.max(1, Math.min(NOTICE_LIMIT, Math.floor(limit) || NOTICE_LIMIT));
  const [rows, count, account] = await database.batch<unknown>(guardian ? [
    database.prepare(`SELECT n.id, n.kind, n.title, n.body, n.href, n.created_at, CASE WHEN g.read_at IS NOT NULL THEN g.read_at WHEN n.created_at <= ${LINK_BASELINE} THEN ${LINK_BASELINE} END AS read_at
      FROM notifications n JOIN parent_links l ON l.parent_account_id = ? AND l.player_account_id = n.account_id
      LEFT JOIN guardian_notice_reads g ON g.parent_account_id = l.parent_account_id AND g.notification_id = n.id
      WHERE n.account_id = ?${left} ORDER BY n.created_at DESC, n.rowid DESC LIMIT ?`).bind(guardian, accountId, ...skip, take),
    database.prepare(`SELECT COUNT(*) AS n FROM notifications n JOIN parent_links l ON l.parent_account_id = ? AND l.player_account_id = n.account_id
      LEFT JOIN guardian_notice_reads g ON g.parent_account_id = l.parent_account_id AND g.notification_id = n.id
      WHERE n.account_id = ? AND g.read_at IS NULL AND n.created_at > ${LINK_BASELINE}${left}`).bind(guardian, accountId, ...skip),
    database.prepare("SELECT notification_sound AS sound FROM account WHERE id = ?").bind(accountId),
  ] : [
    database.prepare("SELECT id, kind, title, body, href, created_at, read_at FROM notifications WHERE account_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?").bind(accountId, take),
    database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND read_at IS NULL").bind(accountId),
    database.prepare("SELECT notification_sound AS sound FROM account WHERE id = ?").bind(accountId),
  ]);
  const items = (rows.results ?? []) as NoticeRow[];
  return {
    unread: (count.results?.[0] as { n: number } | undefined)?.n ?? 0,
    items: items.map(row => ({ id: row.id, kind: row.kind, title: row.title, body: row.body, href: row.href, createdAt: row.created_at, readAt: row.read_at })),
    sound: (account.results?.[0] as { sound: number } | undefined)?.sound !== 0,
  };
}

/** Issue #139: the account's "Play a sound" setting, default on. */
export async function readNotificationSound(database: D1Database, accountId: string) {
  return (await database.prepare("SELECT notification_sound AS sound FROM account WHERE id = ?").bind(accountId).first<{ sound: number }>())?.sound !== 0;
}
export async function saveNotificationSound(database: D1Database, accountId: string, sound: boolean) {
  await database.prepare("UPDATE account SET notification_sound = ? WHERE id = ?").bind(sound ? 1 : 0, accountId).run();
  return sound;
}

/** Marks the account's own unread notifications read: the given IDs, or all of them. Another account's IDs change nothing. Answers how many changed. */
export async function markNotificationsRead(database: D1Database, accountId: string, target: { ids: readonly string[] } | { all: true }, now = new Date().toISOString()) {
  if ("all" in target) return (await database.prepare("UPDATE notifications SET read_at = ? WHERE account_id = ? AND read_at IS NULL").bind(now, accountId).run()).meta.changes ?? 0;
  if (!target.ids.length) return 0;
  const marks = target.ids.map((_, index) => `?${index + 3}`).join(",");
  return (await database.prepare(`UPDATE notifications SET read_at = ?1 WHERE account_id = ?2 AND read_at IS NULL AND id IN (${marks})`).bind(now, accountId, ...target.ids).run()).meta.changes ?? 0;
}

/**
 * Issue #604: a guardian marks the child's notices read for themselves: the given ids, or all of them (the ones they see). Another account's ids, notices already read and notices
 * from before the link change nothing. Answers how many changed. The child's own `read_at` is never written.
 */
export async function markGuardianNoticesRead(database: D1Database, guardianId: string, childId: string, target: { ids: readonly string[] } | { all: true }, now = new Date().toISOString()) {
  const statements = guardianNoticeReadStatements(database, guardianId, childId, now, "all" in target ? { skip: PLAYER_ONLY_NOTICE_KINDS } : { ids: target.ids, skip: PLAYER_ONLY_NOTICE_KINDS });
  if (!statements.length) return 0;
  return (await database.batch(statements)).reduce((sum, result) => sum + (result.meta.changes ?? 0), 0);
}
