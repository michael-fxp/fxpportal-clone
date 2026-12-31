import { migratedContactSql } from "@/lib/player-stage";
import { MIGRATED_LOCKS, isReadOnlyMembership, migratedLockReasons, readOnlyLine } from "@/lib/migrated-access";
import type { MigratedLockReason, ReadOnlyMembership } from "@/lib/migrated-access";
import { profileHasVideo } from "./own-contact";
import { playerTier } from "@/lib/levels";
import { storedBalance } from "@/lib/ghl-balance";
import type { GhlBalance } from "@/lib/ghl-balance";

/**
 * Issue #502 PR A (epic #500): the server side of a migrated player's access. A migrated player is an account whose linked contact is migrated (`migratedContactSql`:
 * `migrated_live_at` set and not new-flow by `newFlowContactSql`, on the contact or a linked account, #516 QA); a new-flow player never takes part. Reads only; logs carry an
 * event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));

type MigratedRow = { contact_id: string; status: string; cv_approved: number; youtube: number; level: string | null; plan_level: string | null };
/** The account's migrated contact and the facts behind its locks, or null (not a migrated player). */
async function migratedFacts(database: D1Database, accountId: string): Promise<{ contactId: string; status: string; cvApproved: boolean; videoLinked: boolean; levelKnown: boolean } | null> {
  const row = await database.prepare(`SELECT c.contact_id, c.status, ${LEVEL_SQL} AS level,
      (SELECT p.playing_level FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.player_account_id = l.account_id AND s.flow_version = 2
        ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1) AS plan_level,
      EXISTS (SELECT 1 FROM player_cvs v WHERE v.contact_id = c.contact_id AND v.status = 'approved') AS cv_approved,
      EXISTS (SELECT 1 FROM player_videos v JOIN player_video_youtube y ON y.video_id = v.id WHERE v.ghl_contact_id = c.contact_id) AS youtube
    FROM player_account_contacts l JOIN player_contacts c ON c.contact_id = l.contact_id
    WHERE l.account_id = ? AND ${migratedContactSql("c")}`).bind(accountId).first<MigratedRow>();
  if (!row) return null;
  // Decision 1 of the build notes: a GHL highlight video link in the contact copy counts as linked, as it counts as done for the video step (#474).
  const videoLinked = row.youtube === 1 || await profileHasVideo(database, row.contact_id).catch(() => { log("migrated_video_read_failed"); return false; });
  return { contactId: row.contact_id, status: row.status, cvApproved: row.cv_approved === 1, videoLinked, levelKnown: playerTier(row.level, row.plan_level) !== null };
}

/**
 * The stored GHL level of the contact copy (`list_json.level`, a tier or ""). Issue #635: the level is known when `playerTier` finds one from it and the newest plan's
 * level (the plan `fitContext` reads), so the lock goes exactly when matching has a tier.
 */
const LEVEL_SQL = "CASE WHEN json_valid(c.list_json) THEN json_extract(c.list_json, '$.level') END";

/** One lock reason as the player pages, Home and the API show it. */
export type MigratedLockItem = { reason: MigratedLockReason; message: string; title: string; href: string };
/** The migrated player's lock reasons (membership first, then what is missing); [] for an account that is not a migrated player or has everything. */
export async function migratedLocks(database: D1Database, accountId: string): Promise<MigratedLockItem[]> {
  const facts = await migratedFacts(database, accountId);
  if (!facts) return [];
  return migratedLockReasons(facts).map(reason => ({ reason, message: MIGRATED_LOCKS[reason].message, title: MIGRATED_LOCKS[reason].title, href: MIGRATED_LOCKS[reason].href }));
}

/**
 * Issue #793: the account's current contact, by the precedence of `ownContactId` (the contact its profile, CV and footage use): the newest registration's contact, or the login's
 * link while that registration has none; never an older registration's. `account` is an SQL expression for the account ID.
 */
export const accountContactSql = (account: string) => `COALESCE((SELECT cs.ghl_contact_id FROM onboarding_submissions cs WHERE cs.player_account_id = ${account}
    ORDER BY cs.submitted_at DESC, cs.rowid DESC LIMIT 1), (SELECT cl.contact_id FROM player_account_contacts cl WHERE cl.account_id = ${account}))`;
/** Issue #793: THE rule for "a completed player", however they were onboarded: an admin marked their contact Completed. Renewing them (Active) ends it. */
export const completedAccountSql = (account: string) => `EXISTS (SELECT 1 FROM player_contacts cc WHERE cc.contact_id = ${accountContactSql(account)} AND cc.status = 'completed')`;
/** Issue #793: whether the account's player is completed. A failed read throws, so a page never shows a completed player live opportunities. */
export async function accountCompleted(database: D1Database, accountId: string): Promise<boolean> {
  return (await readMembership(database, accountId)) === "completed";
}
/**
 * Completed for every player, by the one rule above (issue #793); Paused only for a migrated one (issue #502 decision 4); else NULL. `account` is an SQL expression for the account ID.
 * Issue #906: a write can hold it in its own WHERE, so a player completed after the guard ran is still refused.
 */
export const readOnlyAccountSql = (account: string) => `CASE WHEN ${completedAccountSql(account)} THEN 'completed' ELSE (SELECT c.status FROM player_account_contacts l JOIN player_contacts c ON c.contact_id = l.contact_id
      WHERE l.account_id = ${account} AND c.status = 'paused' AND ${migratedContactSql("c")}) END`;
async function readMembership(database: D1Database, accountId: string): Promise<ReadOnlyMembership | null> {
  const row = await database.prepare(`SELECT ${readOnlyAccountSql("?1")} AS status`).bind(accountId).first<{ status: string | null }>();
  return isReadOnlyMembership(row?.status) ? row.status : null;
}

/**
 * Issue #502 decision 4 (QA fix): THE read-only guard of a player's writes. A completed player (issue #793) or a Paused migrated one may not change their profile, CV or footage: every such
 * route calls this once, after the session check and before the body (the CV routes through `cvUser`, the footage routes through `withOwnVideo`, the rest directly).
 * Answers the 409 to send (`{ error, readOnly }`), or null to go on. Messages, payments, privacy and reading never call it. A failed read is not read-only.
 */
export async function readOnlyRefusal(database: D1Database, accountId: string | undefined): Promise<Response | null> {
  const status = await readOnlyAccount(database, accountId);
  return status && Response.json({ error: readOnlyLine(status), readOnly: status }, { status: 409, headers: { "cache-control": "no-store" } });
}

/** The account's read-only membership (`readMembership`), else null. The guard above and the read-only Home steps read it. */
export async function readOnlyAccount(database: D1Database, accountId: string | undefined): Promise<ReadOnlyMembership | null> {
  if (!accountId) return null;
  return readMembership(database, accountId).catch(() => { log("membership_read_failed"); return null; });
}

/**
 * Decision 4: the read-only membership of a contact (Completed for every player, issue #793; Paused for a migrated one), else null. The CV update request and new footage are refused with it;
 * Messages never reads it. A failed read is not read-only (the actions keep their own checks).
 */
export async function readOnlyMembership(database: D1Database, contactId: string): Promise<ReadOnlyMembership | null> {
  const row = await database.prepare(`SELECT status FROM player_contacts c WHERE c.contact_id = ? AND (c.status = 'completed' OR ${migratedContactSql("c")})`).bind(contactId).first<{ status: string }>()
    .catch(() => { log("membership_read_failed"); return null; });
  return isReadOnlyMembership(row?.status) ? row.status : null;
}

/** Issue #501 (QA fix): THE rule for "a migrated contact" (lib/player-stage, so the live rule shares it without an import cycle). */
export { migratedContactSql };
const BALANCE_SQL = (c: string) => `CASE WHEN json_valid(${c}.list_json) THEN json_extract(${c}.list_json, '$.balance') END`;
const parseBalance = (json: string | null) => { try { return storedBalance(json ? JSON.parse(json) : null); } catch { return storedBalance(null); } };

/** Issue #501: the account's migrated contact and the GHL balance stored in its copy (`list_json.balance`, empty before #501). Null: not a migrated player. */
export async function migratedBalance(database: D1Database, accountId: string): Promise<{ contactId: string; balance: GhlBalance } | null> {
  const row = await database.prepare(`SELECT c.contact_id, ${BALANCE_SQL("c")} AS balance FROM player_account_contacts l JOIN player_contacts c ON c.contact_id = l.contact_id
      WHERE l.account_id = ? AND ${migratedContactSql("c")}`).bind(accountId).first<{ contact_id: string; balance: string | null }>();
  return row ? { contactId: row.contact_id, balance: parseBalance(row.balance) } : null;
}

/** Issue #501 (QA fix): a contact's GHL balance for Player Detail, or null when the contact is not migrated (a new-flow player's state is their plan's). */
export async function contactBalance(database: D1Database, contactId: string): Promise<GhlBalance | null> {
  const row = await database.prepare(`SELECT ${BALANCE_SQL("c")} AS balance FROM player_contacts c WHERE c.contact_id = ? AND ${migratedContactSql("c")}`).bind(contactId).first<{ balance: string | null }>();
  return row ? parseBalance(row.balance) : null;
}

/** Issue #501 (QA fix): every migrated contact's ID, for the Players list (only these rows carry the GHL balance). */
export async function migratedContactIds(database: D1Database): Promise<Set<string>> {
  const { results } = await database.prepare(`SELECT c.contact_id FROM player_contacts c WHERE ${migratedContactSql("c")}`).all<{ contact_id: string }>();
  return new Set(results.map(row => row.contact_id));
}
