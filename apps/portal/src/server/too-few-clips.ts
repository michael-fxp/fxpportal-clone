import { Effect } from "effect";
import { z } from "zod";
import { FOOTAGE_ALREADY_SENT } from "@/lib/too-few-clips";
import { videoActorId } from "@/lib/video";
import type { VideoActor } from "@/lib/video";
import { ConflictError, parseWithZod } from "./effect-http";
import type { AppError } from "./effect-http";
import { footageOpenSql } from "./held-players";
import { TOO_FEW_CLIPS_NOTICE_KIND, tooFewClipsNotice } from "./notifications";

/**
 * Issue #822: the "not enough clips yet" mark (`player_few_clips`, migration 0142). It stands while `cleared_at` is NULL; footage clears it. For staff it is a footage status, so issue
 * #819's rule holds: while the first funds are not confirmed they see no mark and get no notice, or a mark that goes would tell them of footage that is still hidden.
 */

/** The POST's body: the player confirmed. Nothing else is taken, so it cannot name another player. */
const bodySchema = z.strictObject({ tooFewClips: z.literal(true) });

/** When the contact was marked, or null. `staff`: null also while the contact waits for the first funds. */
export async function tooFewClipsAt(database: D1Database, contactId: string, { staff = false } = {}): Promise<string | null> {
  return (await database.prepare(`SELECT f.marked_at FROM player_few_clips f WHERE f.contact_id = ? AND f.cleared_at IS NULL${staff ? ` AND ${footageOpenSql("f.contact_id")}` : ""} ORDER BY f.marked_at DESC LIMIT 1`)
    .bind(contactId).first<{ marked_at: string }>())?.marked_at ?? null;
}

/** Staff: the marks of the Players list's rows, by row ID. A row is a contact, or an open registration (its contact is marked). */
export async function tooFewClipsByRow(database: D1Database, rowIds: readonly string[]): Promise<Record<string, string>> {
  if (!rowIds.length) return {};
  const { results } = await database.prepare(`WITH shown AS (SELECT f.contact_id, f.marked_at FROM player_few_clips f WHERE f.cleared_at IS NULL AND ${footageOpenSql("f.contact_id")})
    SELECT contact_id AS id, marked_at FROM shown WHERE contact_id IN (SELECT value FROM json_each(?1))
    UNION ALL SELECT s.id, shown.marked_at FROM shown JOIN onboarding_submissions s ON s.ghl_contact_id = shown.contact_id WHERE s.id IN (SELECT value FROM json_each(?1))`)
    .bind(JSON.stringify(rowIds)).all<{ id: string; marked_at: string }>();
  return Object.fromEntries(results.map(row => [row.id, row.marked_at]));
}

/** For the batch that stores a first or new video: the mark goes only when that video was stored. */
export const clearTooFewClips = (database: D1Database, contactId: string, videoId: string, at: string) =>
  database.prepare("UPDATE player_few_clips SET cleared_at = ? WHERE contact_id = ? AND cleared_at IS NULL AND EXISTS (SELECT 1 FROM player_videos WHERE id = ?)").bind(at, contactId, videoId);

/**
 * The player, or the guardian acting for them, confirmed. The contact and the actor come from the session (`withOwnVideo`). One batch: every active admin's notice, then the mark, both only
 * while there is no mark, no footage and no anonymised account, so a double press writes one mark and one notice per admin. While the player waits for the first funds the mark is stored
 * with no notice; `fundsReceivedTooFewClipsNotice` sends it then. 409 when the footage is in. The filming guide is not checked: the player may not want to watch it now. No email, and
 * no notice to the player or the parent.
 */
export function markTooFewClips(deps: { database: D1Database; now?: () => number }, player: { contactId: string; name: string; videoUrl: string }, actor: VideoActor, body: unknown): Effect.Effect<Response, AppError> {
  return Effect.gen(function* () {
    yield* parseWithZod(bodySchema, body);
    if (player.videoUrl) return yield* Effect.fail(new ConflictError({ message: FOOTAGE_ALREADY_SENT }));
    const { database } = deps, at = new Date((deps.now ?? Date.now)()).toISOString(), { title, body: text, href } = tooFewClipsNotice(player.name, player.contactId);
    const open = `NOT EXISTS (SELECT 1 FROM player_few_clips WHERE contact_id = ? AND cleared_at IS NULL) AND NOT EXISTS (SELECT 1 FROM player_videos WHERE ghl_contact_id = ?)
      AND NOT EXISTS (SELECT 1 FROM deletion_requests WHERE account_id = ? AND status = 'anonymised')`, values = [player.contactId, player.contactId, actor.id];
    yield* Effect.promise(() => database.batch([
      database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
        SELECT lower(hex(randomblob(16))), a.id, ?, ?, ?, ?, ? FROM account a WHERE a.role = 'admin' AND a.status = 'active' AND ${open} AND ${footageOpenSql("?")}`).bind(TOO_FEW_CLIPS_NOTICE_KIND, title, text, href, at, ...values, player.contactId),
      database.prepare(`INSERT INTO player_few_clips (contact_id, account_id, marked_at, marked_by) SELECT ?, ?, ?, ? WHERE ${open}
        ON CONFLICT(contact_id, account_id) DO UPDATE SET marked_at = excluded.marked_at, marked_by = excluded.marked_by, cleared_at = NULL`).bind(player.contactId, actor.id, at, videoActorId(actor), ...values),
    ]));
    const markedAt = yield* Effect.promise(() => tooFewClipsAt(database, player.contactId));
    if (!markedAt) return yield* Effect.fail(new ConflictError({ message: FOOTAGE_ALREADY_SENT }));
    return Response.json({ ok: true, markedAt }, { headers: { "cache-control": "no-store" } });
  });
}

/**
 * The anonymise statements: the account's marks, also the cleared ones, and the admins' notices about them, which hold the player's name. Found from the account's own rows, never from
 * the contact: a contact whose email changed in GHL is no longer provably the account's. The notices go first. Contact IDs are URL-safe, so `tooFewClipsNotice`'s link is built in SQL as it is.
 */
export function tooFewClipsPrivacyStatements(database: D1Database, accountId: string): D1PreparedStatement[] {
  return [
    database.prepare("DELETE FROM notifications WHERE kind = ? AND href IN (SELECT '/players/' || contact_id FROM player_few_clips WHERE account_id = ?)").bind(TOO_FEW_CLIPS_NOTICE_KIND, accountId),
    database.prepare("DELETE FROM player_few_clips WHERE account_id = ?").bind(accountId),
  ];
}
