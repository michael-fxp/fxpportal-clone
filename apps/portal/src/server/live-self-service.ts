import { actorIdOf } from "@/lib/portal-context";
import { CV_UPDATE_NO_CV, CV_UPDATE_OPEN, NO_SELF_SERVICE, SELF_SERVICE_NOT_LIVE, cvUpdateRequestSchema, selfServiceActions } from "@/lib/live-self-service";
import type { SelfService } from "@/lib/live-self-service";
import type { VideoStatus } from "@/lib/video";
import { CvError, ownContact } from "./cv";
import { cvAdminNotices } from "./cv-notices";
import { isRemovedCv, removedCvSql } from "./cv-removed";
import { filmingGuideGate } from "./filming-guide";
import type { GhlConfig } from "./ghl";
import type { OwnAccount, OwnContact } from "./own-contact";
import { getOwnPlayerJourney } from "./player-detail";
import { playerIsLive } from "./player-stage";
import { cvLabelFor } from "./videos";
import { readOnlyLine } from "@/lib/migrated-access";
import { readOnlyMembership } from "./migrated-access";

/**
 * Issue #490 (epic #474 W3): the live player's self-service on Me, D1 side. The contact always comes from the session (`resolveOwnContact`); no route takes a contact ID.
 * Live is `playerIsLive`, the one live check Home, the nav, Market and Opportunities use, so a player who is not live is refused here as the page hides the actions.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));

/** The player's live state from the same steps as the sidebar (`getOwnPlayerJourney`). A failed read is not live. */
export async function ownLive(config: GhlConfig, database: D1Database, account: OwnAccount, own?: OwnContact): Promise<boolean> {
  try { return await playerIsLive(database, account.id, (await getOwnPlayerJourney(config, database, account, own)).steps); }
  catch { log("self_service_live_failed"); return false; }
}

type Facts = { cv: string | null; open_at: string | null; video_status: VideoStatus | null; video_update: number | null };
/** What Me shows: the two actions for a live player, nothing otherwise. `ghlVideo`: the player's GHL highlight link is on file. A failed read shows nothing. */
export async function readSelfService(database: D1Database, accountId: string, contactId: string, ghlVideo: boolean, live: boolean): Promise<SelfService> {
  if (!live) return NO_SELF_SERVICE;
  // Issue #502 decision 4: a Paused or Completed migrated player keeps the live tabs read-only: neither action, and the reason instead.
  const membership = await readOnlyMembership(database, contactId);
  if (membership) return { ...NO_SELF_SERVICE, readOnly: readOnlyLine(membership) };
  try {
    const row = await database.prepare(`SELECT (SELECT status FROM player_cvs WHERE contact_id = ?1) AS cv,
        (SELECT created_at FROM player_cv_update_requests WHERE contact_id = ?1 AND status = 'open' ORDER BY created_at DESC LIMIT 1) AS open_at,
        (SELECT status FROM player_videos WHERE ghl_contact_id = ?1 ORDER BY status = 'done', created_at DESC, rowid DESC LIMIT 1) AS video_status,
        (SELECT is_update FROM player_videos WHERE ghl_contact_id = ?1 ORDER BY status = 'done', created_at DESC, rowid DESC LIMIT 1) AS video_update`).bind(contactId).first<Facts>();
    const actions = selfServiceActions({
      live, cv: (row?.cv ?? null) as never, openRequestAt: row?.open_at ?? null, ghlVideo,
      video: row?.video_status ? { status: row.video_status, isUpdate: row.video_update === 1 } : null,
    });
    if (actions.newFootage?.state !== "available") return actions as SelfService;
    const [label, guide] = await Promise.all([cvLabelFor(database, contactId, ""), filmingGuideGate(database, accountId)]);
    return { ...actions, newFootage: { state: "available", label, ...(guide ? { guide } : {}) } };
  } catch { log("self_service_read_failed"); return NO_SELF_SERVICE; }
}

/**
 * A live player asks for a CV update (`{ note }`, strict, at most 1000 characters). Refused: not live (403), a Paused or Completed membership (409, issue #502: the read-only guard in `cvUser`), no approved CV (409), or a request already open (409, the
 * unique index repeats the check so a race cannot make two). The admins get the in-app notice, in the same batch and only when the request was written. The CV does not move.
 */
export async function requestCvUpdate(config: GhlConfig, database: D1Database, account: OwnAccount, body: unknown, now = new Date().toISOString()): Promise<{ status: "open"; requestedAt: string }> {
  const input = cvUpdateRequestSchema.safeParse(body);
  if (!input.success) throw new CvError(input.error.issues[0]?.message ?? "Say what should change on your CV.", 400);
  const own = await ownContact(config, database, account);
  if (!(await ownLive(config, database, account, own))) throw new CvError(SELF_SERVICE_NOT_LIVE, 403);
  const cv = await database.prepare("SELECT status, player_name, file_key FROM player_cvs WHERE contact_id = ?").bind(own.contactId).first<{ status: string; player_name: string; file_key: string | null }>();
  if (cv?.status !== "approved" || isRemovedCv(cv)) throw new CvError(CV_UPDATE_NO_CV, 409);
  const id = crypto.randomUUID();
  const notices = await cvAdminNotices(database, { kind: "cv_update_request", eventKey: `update|${id}`, contactId: own.contactId, player: cv.player_name || own.player.name, at: now,
    when: { sql: "EXISTS (SELECT 1 FROM player_cv_update_requests WHERE id = ?)", values: [id] } });
  let written = false;
  try {
    const [insert] = await database.batch([
      database.prepare(`INSERT INTO player_cv_update_requests (id, contact_id, account_id, note, status, created_at) SELECT ?, ?, ?, ?, 'open', ?
        WHERE EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = ? AND c.status = 'approved' AND NOT ${removedCvSql("c")}) AND NOT EXISTS (SELECT 1 FROM player_cv_update_requests WHERE contact_id = ? AND status = 'open')`)
        .bind(id, own.contactId, actorIdOf(account), input.data.note, now, own.contactId, own.contactId),
      ...notices,
    ]);
    written = insert.meta.changes === 1;
  } catch (error) {
    if (!String(error).includes("UNIQUE")) throw error;
  }
  if (!written) throw new CvError(CV_UPDATE_OPEN, 409);
  log("cv_update_requested");
  return { status: "open", requestedAt: now };
}
