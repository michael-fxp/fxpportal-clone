import { Effect } from "effect";
import { z } from "zod";
import { FOOTAGE_ALREADY_SENT, TOO_FEW_CLIPS_FAILED } from "@/lib/too-few-clips";
import { videoActorId } from "@/lib/video";
import type { VideoActor } from "@/lib/video";
import { ConflictError, parseWithZod } from "./effect-http";
import type { AppError } from "./effect-http";
import { footageOpenSql } from "./held-players";
import { ACTIVE_ADMINS } from "./notifications";

/*
 * Issue #822: the "not enough clips yet" mark (`player_few_clips`, migration 0142). Every query on the mark and on its notices is in this file, under three rules:
 * - A mark is its account's, never a contact's. Only the player's own footage or an anonymise ends it. GHL changes what a page shows (a highlight link comes before the mark), never the mark.
 * - For staff it is a footage status (#819): while the first funds are not confirmed they see no mark and get no notice, or a mark that goes would tell them of hidden footage.
 * - A notice is one mark's: its link ends with the mark's id. So it is sent once per mark, and goes with its own account's marks only.
 */

const TOO_FEW_CLIPS_NOTICE_KIND = "too_few_clips";
/** The admins' notice. It says what the player said, so it stays true whatever GHL holds. The portal tells nobody else, so an admin contacts the player. `{player}` is the account's name. */
const NOTICE = { title: "{player} said they don't have enough clips yet", body: "Contact them by hand. The portal has sent them no message." };
/** True (SQL) for a notice of mark `f`. Player Detail ignores `clips`. A D1 LIKE pattern has at most 50 bytes: this one has 44. */
const noticeOfMark = (href: string) => `${href} LIKE '%?clips=' || f.id`;

/** When the account said it, while the mark stands; or null. For the player's own pages. */
export async function tooFewClipsAt(database: D1Database, accountId: string): Promise<string | null> {
  return (await database.prepare("SELECT marked_at FROM player_few_clips WHERE account_id = ? AND cleared_at IS NULL").bind(accountId).first<{ marked_at: string }>())?.marked_at ?? null;
}

/** The same for staff, who read the account on a contact: null while the contact's first funds are not confirmed. The caller leaves it out when the player has a video. */
export async function staffTooFewClipsAt(database: D1Database, contactId: string, accountId: string): Promise<string | null> {
  return (await database.prepare(`SELECT marked_at FROM player_few_clips WHERE account_id = ?1 AND cleared_at IS NULL AND ${footageOpenSql("?2")}`).bind(accountId, contactId).first<{ marked_at: string }>())?.marked_at ?? null;
}

/** The contact of registration `s`: its own, else its account's login link. */
const REGISTRATION_CONTACT = "COALESCE(s.ghl_contact_id, (SELECT l.contact_id FROM player_account_contacts l WHERE l.account_id = s.player_account_id))";
/**
 * Staff: the marks of the Players list's rows, by row ID, once the first funds are confirmed. A registration's row has its account's mark. A contact's row has the mark of the account
 * Player Detail shows: the newest registration's, else the login link's. The caller leaves out a row with a video.
 */
export async function tooFewClipsByRow(database: D1Database, rowIds: readonly string[]): Promise<Record<string, string>> {
  if (!rowIds.length) return {};
  const { results } = await database.prepare(`WITH marked AS (SELECT account_id, marked_at FROM player_few_clips WHERE cleared_at IS NULL),
      contacts AS (SELECT l.contact_id, marked.account_id, marked.marked_at FROM marked JOIN player_account_contacts l ON l.account_id = marked.account_id
        UNION SELECT s.ghl_contact_id, marked.account_id, marked.marked_at FROM marked JOIN onboarding_submissions s ON s.player_account_id = marked.account_id WHERE s.ghl_contact_id IS NOT NULL)
    SELECT c.contact_id AS id, c.marked_at FROM contacts c WHERE c.contact_id IN (SELECT value FROM json_each(?1)) AND ${footageOpenSql("c.contact_id")}
      AND c.account_id = COALESCE((SELECT n.player_account_id FROM onboarding_submissions n WHERE n.ghl_contact_id = c.contact_id AND n.player_account_id IS NOT NULL ORDER BY n.submitted_at DESC, n.rowid DESC LIMIT 1),
        (SELECT l.account_id FROM player_account_contacts l WHERE l.contact_id = c.contact_id))
    UNION ALL SELECT s.id, marked.marked_at FROM marked JOIN onboarding_submissions s ON s.player_account_id = marked.account_id
      WHERE s.id IN (SELECT value FROM json_each(?1)) AND ${footageOpenSql(REGISTRATION_CONTACT)}`).bind(JSON.stringify(rowIds)).all<{ id: string; marked_at: string }>();
  return Object.fromEntries(results.map(row => [row.id, row.marked_at]));
}

/** For the batch that stores a first or new video: the sender's mark goes only when that video was stored. */
export const clearTooFewClips = (database: D1Database, accountId: string, videoId: string, at: string) =>
  database.prepare("UPDATE player_few_clips SET cleared_at = ? WHERE account_id = ? AND cleared_at IS NULL AND EXISTS (SELECT 1 FROM player_videos WHERE id = ?)").bind(at, accountId, videoId);

/**
 * The notice of each standing mark `f` that no admin was told of, to every active admin, once the first funds of `contact` (SQL) are confirmed. None without a contact to link to.
 * `from`: the marks to look at, joined as `f`; `where` and `values`: the condition on them, from `?4`.
 */
const noticeStatement = (database: D1Database, at: string, { from, contact, where }: { from: string; contact: string; where: string }, ...values: unknown[]) =>
  database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
    SELECT lower(hex(randomblob(16))), a.id, '${TOO_FEW_CLIPS_NOTICE_KIND}', replace(?1, '{player}', COALESCE(NULLIF(trim(own.name), ''), 'A player')), ?2, '/players/' || ${contact} || '?clips=' || f.id, max(?3, f.marked_at)
    FROM ${from} LEFT JOIN account own ON own.id = f.account_id JOIN account a ON ${ACTIVE_ADMINS}
    WHERE ${where} AND f.cleared_at IS NULL AND ${contact} IS NOT NULL AND ${footageOpenSql(contact)}
      AND NOT EXISTS (SELECT 1 FROM notifications told WHERE told.kind = '${TOO_FEW_CLIPS_NOTICE_KIND}' AND ${noticeOfMark("told.href")})`)
    .bind(NOTICE.title, NOTICE.body, at, ...values);

/** The POST's body: the player confirmed. Nothing else is taken, so it cannot name another player. */
const bodySchema = z.strictObject({ tooFewClips: z.literal(true) });

/**
 * The player, or the guardian acting for them, confirmed. The contact and the actor come from the session (`withOwnVideo`), which matched the contact's email to the account. One batch:
 * the mark, only while the account is not anonymised and has no mark, and the contact has no video; then the notice of that mark. So a double press writes one mark and one notice per
 * admin. While the player waits for the first funds the notice is held; `fundsReceivedTooFewClipsNotice` sends it then. The filming guide is not checked: the player may not want to
 * watch it now. No email, and no notice to the player or the parent.
 */
export function markTooFewClips(deps: { database: D1Database; now?: () => number }, player: { contactId: string; videoUrl: string }, actor: VideoActor, body: unknown): Effect.Effect<Response, AppError> {
  return Effect.gen(function* () {
    yield* parseWithZod(bodySchema, body);
    if (player.videoUrl) return yield* Effect.fail(new ConflictError({ message: FOOTAGE_ALREADY_SENT }));
    const { database } = deps, at = new Date((deps.now ?? Date.now)()).toISOString(), id = crypto.randomUUID();
    yield* Effect.promise(() => database.batch([
      database.prepare(`INSERT INTO player_few_clips (id, account_id, marked_at, marked_by) SELECT ?1, ?2, ?3, ?4
        WHERE NOT EXISTS (SELECT 1 FROM player_videos WHERE ghl_contact_id = ?5) AND NOT EXISTS (SELECT 1 FROM player_few_clips WHERE account_id = ?2 AND cleared_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM deletion_requests WHERE account_id = ?2 AND status = 'anonymised')`).bind(id, actor.id, at, videoActorId(actor), player.contactId),
      noticeStatement(database, at, { from: "player_few_clips f", contact: "?5", where: "f.id = ?4" }, id, player.contactId),
    ]));
    const markedAt = yield* Effect.promise(() => tooFewClipsAt(database, actor.id));
    if (markedAt) return Response.json({ ok: true, markedAt }, { headers: { "cache-control": "no-store" } });
    const sent = yield* Effect.promise(() => database.prepare("SELECT 1 AS sent FROM player_videos WHERE ghl_contact_id = ? LIMIT 1").bind(player.contactId).first());
    return yield* Effect.fail(new ConflictError({ message: sent ? FOOTAGE_ALREADY_SENT : TOO_FEW_CLIPS_FAILED }));
  });
}

/** The notice held back while the player waited for funds, for the Funds received batch of one registration (after its status update): the mark of that registration's own account. */
export const fundsReceivedTooFewClipsNotice = (database: D1Database, submissionId: string, at: string) =>
  noticeStatement(database, at, { from: "onboarding_submissions s JOIN player_few_clips f ON f.account_id = s.player_account_id", contact: REGISTRATION_CONTACT, where: "s.id = ?4" }, submissionId);

/** The anonymise statements: the account's marks, also the cleared ones, and the notices of those marks, which hold the player's name. The notices go first. */
export function tooFewClipsPrivacyStatements(database: D1Database, accountId: string): D1PreparedStatement[] {
  return [
    database.prepare(`DELETE FROM notifications WHERE kind = '${TOO_FEW_CLIPS_NOTICE_KIND}' AND EXISTS (SELECT 1 FROM player_few_clips f WHERE f.account_id = ? AND ${noticeOfMark("notifications.href")})`).bind(accountId),
    database.prepare("DELETE FROM player_few_clips WHERE account_id = ?").bind(accountId),
  ];
}

/** The player's data export: every mark of the account. */
export async function exportTooFewClips(database: D1Database, accountId: string) {
  const { results } = await database.prepare("SELECT marked_at, cleared_at FROM player_few_clips WHERE account_id = ? ORDER BY marked_at").bind(accountId).all<{ marked_at: string; cleared_at: string | null }>();
  return results.map(row => ({ markedAt: row.marked_at, clearedAt: row.cleared_at }));
}
