import { MIGRATED_LOCKS, isReadOnlyMembership, migratedLockReasons, readOnlyLine } from "@/lib/migrated-access";
import type { MigratedLockReason, ReadOnlyMembership } from "@/lib/migrated-access";
import { profileHasVideo } from "./staff-readiness";
import { levelTier } from "@/lib/levels";
import type { LevelTier } from "@/lib/levels";
import { storedBalance } from "@/lib/ghl-balance";
import type { GhlBalance } from "@/lib/ghl-balance";

/**
 * Issue #502 PR A (epic #500): the server side of a migrated player's access. A migrated player is an account whose linked contact has `migrated_live_at` and no new-flow
 * (`flow_version = 2`) registration; a new-flow player never takes part. Reads only; logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));

type MigratedRow = { contact_id: string; status: string; cv_approved: number; youtube: number; level: string | null; has_plan: number };
/** The account's migrated contact and the facts behind its locks, or null (not a migrated player). */
async function migratedFacts(database: D1Database, accountId: string): Promise<{ contactId: string; status: string; cvApproved: boolean; videoLinked: boolean; levelKnown: boolean } | null> {
  const row = await database.prepare(`SELECT c.contact_id, c.status, ${LEVEL_SQL} AS level,
      EXISTS (SELECT 1 FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.player_account_id = l.account_id AND p.playing_level IS NOT NULL AND trim(p.playing_level) <> '') AS has_plan,
      EXISTS (SELECT 1 FROM player_cvs v WHERE v.contact_id = c.contact_id AND v.status = 'approved') AS cv_approved,
      EXISTS (SELECT 1 FROM player_videos v JOIN player_video_youtube y ON y.video_id = v.id WHERE v.ghl_contact_id = c.contact_id) AS youtube
    FROM player_account_contacts l JOIN player_contacts c ON c.contact_id = l.contact_id
    WHERE l.account_id = ? AND c.migrated_live_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.ghl_contact_id = c.contact_id AND s.flow_version = 2)
      AND NOT EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.player_account_id = l.account_id AND s.flow_version = 2)`).bind(accountId).first<MigratedRow>();
  if (!row) return null;
  // Decision 1 of the build notes: a GHL highlight video link in the contact copy counts as linked, as it counts as done for the video step (#474).
  const videoLinked = row.youtube === 1 || await profileHasVideo(database, row.contact_id).catch(() => { log("migrated_video_read_failed"); return false; });
  return { contactId: row.contact_id, status: row.status, cvApproved: row.cv_approved === 1, videoLinked, levelKnown: row.has_plan === 1 || levelTier(row.level) !== null };
}

/** The stored GHL level of the contact copy (`list_json.level`, a tier or ""). */
const LEVEL_SQL = "CASE WHEN json_valid(c.list_json) THEN json_extract(c.list_json, '$.level') END";
/**
 * Senior Developer decision (9 Dec 2026, #502 PR A): the tier of a migrated player, from the GHL level stored in their contact copy (the Application Playing Level, else
 * GHL's "Level"), or null (not a migrated player, or no level). The fit uses it only when the player has no plan with a playing level: a plan's level always wins.
 */
export async function migratedTier(database: D1Database, accountId: string): Promise<LevelTier | null> {
  const row = await database.prepare(`SELECT ${LEVEL_SQL} AS level FROM player_account_contacts l JOIN player_contacts c ON c.contact_id = l.contact_id
    WHERE l.account_id = ? AND c.migrated_live_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.ghl_contact_id = c.contact_id AND s.flow_version = 2)`)
    .bind(accountId).first<{ level: string | null }>();
  return levelTier(row?.level);
}

/** One lock reason as the player pages, Home and the API show it. */
export type MigratedLockItem = { reason: MigratedLockReason; message: string; title: string; href: string };
/** The migrated player's lock reasons (membership first, then what is missing); [] for an account that is not a migrated player or has everything. */
export async function migratedLocks(database: D1Database, accountId: string): Promise<MigratedLockItem[]> {
  const facts = await migratedFacts(database, accountId);
  if (!facts) return [];
  return migratedLockReasons(facts).map(reason => ({ reason, message: MIGRATED_LOCKS[reason].message, title: MIGRATED_LOCKS[reason].title, href: MIGRATED_LOCKS[reason].href }));
}

/**
 * Issue #502 decision 4 (QA fix): THE read-only guard of a player's writes. A Paused or Completed migrated player may not change their profile, CV or footage: every such
 * route calls this once, after the session check and before the body (the CV routes through `cvUser`, the footage routes through `withOwnVideo`, the rest directly).
 * Answers the 409 to send (`{ error, readOnly }`), or null to go on. Messages, payments, privacy and reading never call it. A failed read is not read-only.
 */
export async function readOnlyRefusal(database: D1Database, accountId: string | undefined): Promise<Response | null> {
  const status = await readOnlyAccount(database, accountId);
  return status && Response.json({ error: readOnlyLine(status), readOnly: status }, { status: 409, headers: { "cache-control": "no-store" } });
}

/** The read-only membership (Paused or Completed) of the account's migrated contact, else null. The guard above and the read-only Home steps read it. */
export async function readOnlyAccount(database: D1Database, accountId: string | undefined): Promise<ReadOnlyMembership | null> {
  if (!accountId) return null;
  const row = await database.prepare(`SELECT c.status FROM player_account_contacts l JOIN player_contacts c ON c.contact_id = l.contact_id
      WHERE l.account_id = ? AND c.migrated_live_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.ghl_contact_id = c.contact_id AND s.flow_version = 2)
      AND NOT EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.player_account_id = l.account_id AND s.flow_version = 2)`).bind(accountId).first<{ status: string }>()
    .catch(() => { log("membership_read_failed"); return null; });
  return isReadOnlyMembership(row?.status) ? row.status : null;
}

/**
 * Decision 4: the read-only membership of a migrated player's contact (Paused or Completed), else null. The CV update request and new footage are refused with it;
 * Messages never reads it. A failed read is not read-only (the actions keep their own checks).
 */
export async function readOnlyMembership(database: D1Database, contactId: string): Promise<ReadOnlyMembership | null> {
  const row = await database.prepare(`SELECT status FROM player_contacts c WHERE c.contact_id = ? AND c.migrated_live_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.ghl_contact_id = c.contact_id AND s.flow_version = 2)`).bind(contactId).first<{ status: string }>()
    .catch(() => { log("membership_read_failed"); return null; });
  return isReadOnlyMembership(row?.status) ? row.status : null;
}

/**
 * Issue #501 (QA fix): THE rule for "a migrated contact", whose balance comes from GHL. `migrated_live_at` set and no new-flow (`flow_version = 2`) registration, neither
 * on the contact nor on an account linked to it. The balance lock, Sent to club, Player Detail and the Players list all use this one condition, so the staff display and the
 * lock cannot disagree: a new-flow player's money always comes from their plan, never from the GHL fields. `c` is the `player_contacts` table or alias.
 */
export const migratedContactSql = (c: string) => `(${c}.migrated_live_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM onboarding_submissions ms WHERE ms.ghl_contact_id = ${c}.contact_id AND ms.flow_version = 2)
  AND NOT EXISTS (SELECT 1 FROM player_account_contacts ml JOIN onboarding_submissions ms ON ms.player_account_id = ml.account_id WHERE ml.contact_id = ${c}.contact_id AND ms.flow_version = 2))`;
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
