/*
 * Issue #269: in-app notifications for CV moves, next to the emails (which do not change). Each notice has a fixed ID made from its kind, the event's key and the recipient, and is
 * written with `INSERT OR IGNORE`, so a retried write never makes a second row. A move's notices run in the move's own D1 batch and only when the move happened (`when`).
 */
import type { CvNoticeKind } from "@/lib/cv";
/** The kinds are named in the lifecycle table (`CV_RULES` in lib/cv.ts); this file holds their words and writes them. */
export type { CvNoticeKind };
type CvNoticeText = { title: string; body: string };

export const CV_NOTICES: Record<CvNoticeKind, CvNoticeText> = {
  cv_ready: { title: "Your CV is ready to review", body: "Approve it or ask for a change." },
  cv_revised: { title: "Your revised CV is ready", body: "We made your changes. Approve it or ask for another change." },
  cv_failed: { title: "Your CV needs a change", body: "The team left you a note. Open your CV to see it." },
  cv_approved: { title: "Your CV is approved", body: "Your CV is ready to share with clubs." },
  cv_changes_requested: { title: "The team asked for changes to your CV", body: "Open your CV to read the note, then reply to the team in Messages with what to change." },
  cv_regenerated: { title: "Your CV now has your highlight video", body: "We added your approved video link to your CV." },
  /** Admins; `{player}` is the player's name. */
  cv_change_request: { title: "{player} asked for changes to their CV", body: "Open CV Review to see the note." },
  /** Issue #490: a live player's CV update request. `cv_update_declined` carries the staff note as its body. */
  cv_updated: { title: "Your CV was updated", body: "The team replaced your CV with the updated version. Download CV and Share card show it now." },
  cv_update_declined: { title: "Your CV update request was closed", body: "The team left you a note." },
  /** Admins: a highlight video was approved while the CV's PDF is one the admin uploaded, so the portal leaves it alone. */
  cv_video_link_needed: { title: "{player}'s highlight video was approved", body: "Add the video link in the CV Generator, then upload a new PDF." },
  /** Admins. */
  cv_update_request: { title: "{player} asked for a CV update", body: "Open CV Review to see what should change." },
};

/** The player's CV tab, as the CV emails link it (`cvTabLink` in lib/cv-mail.ts). */
export const CV_TAB_PATH = "/player/home?step=cv";
export const cvReviewPath = (contactId: string) => `/cv-review/${encodeURIComponent(contactId)}`;

/** The notice's fixed ID: `cv-` and the first 40 hex of SHA-256 of kind, event key and recipient (44 characters, under the read route's 64). */
export async function cvNoticeId(kind: CvNoticeKind, eventKey: string, accountId: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${kind}\n${eventKey}\n${accountId}`)));
  return `cv-${[...digest.slice(0, 20)].map(byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** The event key of one CV move: the contact, the move and its time (the time of its `player_cv_events` row). */
export const cvEventKey = (contactId: string, from: string, to: string, at: string) => `${contactId}|${from}>${to}|${at}`;

/** A SQL condition with its values, for example "the move happened". */
export type CvNoticeWhen = { sql: string; values: unknown[] };

/**
 * One notice to one account, as `INSERT OR IGNORE` (a fixed ID, so a retry or a double click adds nothing), written when `when` holds and only for an active or invited account, never a disabled one.
 * Invited players cannot sign in yet: they have no password until they set one, and the notice waits in their bell for that first sign-in (issue #655). Keep `invited` here for every CV notice kind. `player` fills `{player}` in the title.
 */
export async function cvNoticeStatement(database: D1Database, input: { kind: CvNoticeKind; eventKey: string; accountId: string; href: string; at: string; player?: string; when?: CvNoticeWhen; /** Issue #490: a body of its own (the staff note of a declined update request). */ body?: string }) {
  const text = { ...CV_NOTICES[input.kind], ...(input.body ? { body: input.body } : {}) }, title = text.title.replace("{player}", input.player?.trim() || "A player");
  const when = input.when ? ` AND ${input.when.sql}` : "";
  return database.prepare(`INSERT OR IGNORE INTO notifications (id, account_id, kind, title, body, href, created_at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM account WHERE id = ? AND status IN ('active', 'invited'))${when}`)
    .bind(await cvNoticeId(input.kind, input.eventKey, input.accountId), input.accountId, input.kind, title, text.body, input.href, input.at, input.accountId, ...(input.when?.values ?? []));
}

/** The player's notice for a move, linking to the CV tab. */
export const cvPlayerNotice = (database: D1Database, input: { kind: CvNoticeKind; eventKey: string; accountId: string; at: string; when?: CvNoticeWhen; body?: string; href?: string }) =>
  cvNoticeStatement(database, { ...input, href: input.href ?? CV_TAB_PATH });

/** The active admins' IDs, read before a batch so each admin's notice gets its own fixed ID. */
export async function activeAdminIds(database: D1Database) {
  return (await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active' ORDER BY id").all<{ id: string }>()).results.map(row => row.id);
}

/** The admins' notices for a move, each linking to the CV's review page. */
export async function cvAdminNotices(database: D1Database, input: { kind: CvNoticeKind; eventKey: string; contactId: string; player: string; at: string; when?: CvNoticeWhen }) {
  const admins = await activeAdminIds(database);
  return Promise.all(admins.map(accountId => cvNoticeStatement(database, { ...input, accountId, href: cvReviewPath(input.contactId) })));
}

/** The condition that a CV move happened: the row is now in `status`, stamped at `at`. Matches `applyMove`, which sets `updated_at` to the move's time. */
export const cvMoved = (contactId: string, status: string, at: string): CvNoticeWhen => ({ sql: "EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ? AND status = ? AND updated_at = ?)", values: [contactId, status, at] });

/** Best effort, outside a move's batch: a failed notice is logged by event name and never reaches the caller. */
export async function writeCvNotices(database: D1Database, statements: D1PreparedStatement[]) {
  if (!statements.length) return;
  try { await database.batch(statements); } catch { console.error(JSON.stringify({ event: "cv_notification_failed" })); }
}
