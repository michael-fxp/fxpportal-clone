import { Effect } from "effect";
import { z } from "zod";
import { FOOTAGE_ALREADY_SENT, TOO_FEW_CLIPS_FAILED } from "@/lib/too-few-clips";
import { videoActorId } from "@/lib/video";
import type { VideoActor } from "@/lib/video";
import { ConflictError, parseWithZod } from "./effect-http";
import type { AppError } from "./effect-http";
import { footageOpenSql } from "./held-players";
import { ACTIVE_ADMINS, ofRegistration } from "./notifications";
import { profileHasVideo } from "./own-contact";
import { accountForContactSql } from "./player-stage";

/*
 * Issue #822: the "not enough clips yet" mark (`player_few_clips`, migration 0142). Every query on the mark and on its notices is in this file, under three rules:
 * - A mark is its account's, and counts only while that account owns the contact (`accountForContact`) and the contact has no video, in the portal or in GHL (`standingSql`).
 * - For staff it is a footage status (#819): while the first funds are not confirmed they see no mark and get no notice, or a mark that goes would tell them of hidden footage.
 * - A notice is one mark's: its link holds the mark's id. So it is sent once per mark, and goes with its own account's marks only.
 */

const TOO_FEW_CLIPS_NOTICE_KIND = "too_few_clips";
/** The admins' notice. The portal tells nobody else, so an admin contacts the player. `{player}` is the name. */
const NOTICE = { title: "{player} doesn't have enough clips yet", body: "Contact them by hand. The portal has sent them no message." };
/** The link of a mark's notice: Player Detail, which ignores `clips`. Contact IDs are URL-safe. `f` is the mark. */
const NOTICE_HREF = "'/players/' || f.contact_id || '?clips=' || f.id";

/** No portal video and no highlight link in GHL's list copy. `contact` must be qualified, or bound. */
const noVideoSql = (contact: string) => `NOT EXISTS (SELECT 1 FROM player_videos few_v WHERE few_v.ghl_contact_id = ${contact})
  AND NOT EXISTS (SELECT 1 FROM player_contacts few_p WHERE few_p.contact_id = ${contact} AND CASE WHEN json_valid(few_p.list_json) THEN COALESCE(json_extract(few_p.list_json, '$.videoUrl'), '') <> '' END)`;
/** THE rule for a mark `f` that counts. */
const standingSql = `(f.cleared_at IS NULL AND f.account_id = (${accountForContactSql("f.contact_id")}) AND ${noVideoSql("f.contact_id")})`;
/** The same, for staff. */
const staffStandingSql = `(${standingSql} AND ${footageOpenSql("f.contact_id")})`;

/**
 * When the contact was marked, or null. `accountId`: the player who reads, who sees only their own mark; null for staff, who see the owner's. `ghlVideo`: the profile has a highlight
 * link, when the caller read the profile already; else it is read as the player's Home reads it (`profileHasVideo`), so the mark ends when the video step is complete.
 */
export async function tooFewClipsAt(database: D1Database, contactId: string, accountId: string | null, { staff = false, ghlVideo }: { staff?: boolean; ghlVideo?: boolean } = {}): Promise<string | null> {
  const mark = await database.prepare(`SELECT f.marked_at FROM player_few_clips f WHERE f.contact_id = ?1 AND (?2 IS NULL OR f.account_id = ?2) AND ${staff ? staffStandingSql : standingSql}`)
    .bind(contactId, accountId).first<{ marked_at: string }>();
  return mark && !(ghlVideo ?? await profileHasVideo(database, contactId)) ? mark.marked_at : null;
}

/** Staff: the marks of the Players list's rows, by row ID. A row is a contact, or an open registration of the mark's account. */
export async function tooFewClipsByRow(database: D1Database, rowIds: readonly string[]): Promise<Record<string, string>> {
  if (!rowIds.length) return {};
  const { results } = await database.prepare(`WITH shown AS (SELECT f.contact_id, f.account_id, f.marked_at FROM player_few_clips f WHERE ${staffStandingSql})
    SELECT contact_id AS id, marked_at FROM shown WHERE contact_id IN (SELECT value FROM json_each(?1))
    UNION ALL SELECT s.id, shown.marked_at FROM shown JOIN onboarding_submissions s ON s.ghl_contact_id = shown.contact_id AND s.player_account_id = shown.account_id
      WHERE s.id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(rowIds)).all<{ id: string; marked_at: string }>();
  return Object.fromEntries(results.map(row => [row.id, row.marked_at]));
}

/** For the batch that stores a first or new video: the sender's mark goes only when that video was stored. */
export const clearTooFewClips = (database: D1Database, contactId: string, accountId: string, videoId: string, at: string) =>
  database.prepare("UPDATE player_few_clips SET cleared_at = ? WHERE contact_id = ? AND account_id = ? AND cleared_at IS NULL AND EXISTS (SELECT 1 FROM player_videos WHERE id = ?)").bind(at, contactId, accountId, videoId);

/** The notice of each mark `f` that staff see and that no admin was told of, to every active admin. `from`: the marks to look at, joined as `f`; `where` and `values`: the condition on them, from `?4`. */
const noticeStatement = (database: D1Database, at: string, from: string, where: string, ...values: unknown[]) =>
  database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
    SELECT lower(hex(randomblob(16))), a.id, '${TOO_FEW_CLIPS_NOTICE_KIND}', replace(?1, '{player}', COALESCE(NULLIF(trim(p.first_name || ' ' || p.last_name), ''), NULLIF(trim(own.name), ''), 'A player')), ?2, ${NOTICE_HREF}, max(?3, f.marked_at)
    FROM ${from} LEFT JOIN player_contacts p ON p.contact_id = f.contact_id LEFT JOIN account own ON own.id = f.account_id JOIN account a ON ${ACTIVE_ADMINS}
    WHERE ${where} AND ${staffStandingSql} AND NOT EXISTS (SELECT 1 FROM notifications told WHERE told.kind = '${TOO_FEW_CLIPS_NOTICE_KIND}' AND told.href = ${NOTICE_HREF})`)
    .bind(NOTICE.title, NOTICE.body, at, ...values);

/** The POST's body: the player confirmed. Nothing else is taken, so it cannot name another player. */
const bodySchema = z.strictObject({ tooFewClips: z.literal(true) });

/**
 * The player, or the guardian acting for them, confirmed. The contact and the actor come from the session (`withOwnVideo`). One batch: the mark, only while the account owns the contact,
 * is not anonymised, and has no mark and no video; then the notice of that mark. So a double press writes one mark and one notice per admin. While the player waits for the first funds
 * the notice is held; `fundsReceivedTooFewClipsNotice` sends it then. The filming guide is not checked: the player may not want to watch it now. No email, and no notice to the player
 * or the parent.
 */
export function markTooFewClips(deps: { database: D1Database; now?: () => number }, player: { contactId: string; videoUrl: string }, actor: VideoActor, body: unknown): Effect.Effect<Response, AppError> {
  return Effect.gen(function* () {
    yield* parseWithZod(bodySchema, body);
    if (player.videoUrl) return yield* Effect.fail(new ConflictError({ message: FOOTAGE_ALREADY_SENT }));
    const { database } = deps, at = new Date((deps.now ?? Date.now)()).toISOString(), id = crypto.randomUUID();
    yield* Effect.promise(() => database.batch([
      database.prepare(`INSERT INTO player_few_clips (id, contact_id, account_id, marked_at, marked_by) SELECT ?1, ?2, ?3, ?4, ?5
        WHERE (${accountForContactSql("?2")}) = ?3 AND ${noVideoSql("?2")} AND NOT EXISTS (SELECT 1 FROM player_few_clips WHERE contact_id = ?2 AND account_id = ?3 AND cleared_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM deletion_requests WHERE account_id = ?3 AND status = 'anonymised')`).bind(id, player.contactId, actor.id, at, videoActorId(actor)),
      noticeStatement(database, at, "player_few_clips f", "f.id = ?4", id),
    ]));
    const markedAt = yield* Effect.promise(() => tooFewClipsAt(database, player.contactId, actor.id, { ghlVideo: false }));
    if (markedAt) return Response.json({ ok: true, markedAt }, { headers: { "cache-control": "no-store" } });
    const sent = yield* Effect.promise(() => database.prepare(`SELECT 1 AS sent WHERE NOT (${noVideoSql("?1")})`).bind(player.contactId).first());
    return yield* Effect.fail(new ConflictError({ message: sent ? FOOTAGE_ALREADY_SENT : TOO_FEW_CLIPS_FAILED }));
  });
}

/** The notice held back while the player waited for funds, for the Funds received batch of one registration (after its status update), next to the footage's (`fundsReceivedVideoNotice`). */
export const fundsReceivedTooFewClipsNotice = (database: D1Database, submissionId: string, at: string) =>
  noticeStatement(database, at, `onboarding_submissions s JOIN player_few_clips f ON ${ofRegistration("f.contact_id")}`, "s.id = ?4", submissionId);

/** The anonymise statements: the account's marks, also the cleared ones and those on a contact it no longer owns, and the notices of those marks, which hold the player's name. The notices go first. */
export function tooFewClipsPrivacyStatements(database: D1Database, accountId: string): D1PreparedStatement[] {
  return [
    database.prepare(`DELETE FROM notifications WHERE kind = '${TOO_FEW_CLIPS_NOTICE_KIND}' AND href IN (SELECT ${NOTICE_HREF} FROM player_few_clips f WHERE f.account_id = ?)`).bind(accountId),
    database.prepare("DELETE FROM player_few_clips WHERE account_id = ?").bind(accountId),
  ];
}

/** The player's data export: every mark of the account. */
export async function exportTooFewClips(database: D1Database, accountId: string) {
  const { results } = await database.prepare("SELECT marked_at, cleared_at FROM player_few_clips WHERE account_id = ? ORDER BY marked_at").bind(accountId).all<{ marked_at: string; cleared_at: string | null }>();
  return results.map(row => ({ markedAt: row.marked_at, clearedAt: row.cleared_at }));
}
