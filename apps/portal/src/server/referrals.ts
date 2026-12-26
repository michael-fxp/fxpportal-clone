import { newReferralCode, isReferrerStatus, provenAdult, referralEmail, referralPhone, referralPhoneSql, referralUrl } from "@/lib/referral";
import type { ReferralRejection, ReferrerStatus } from "@/lib/referral";
import { whatsappNumber, withDefaults } from "@/lib/onboarding";
import { actsAsGuardian } from "@/lib/portal-context";
import { parseCopy } from "@/lib/ghl-contact";
import { WORKFLOW_ACTIONS, birthDate } from "@/lib/players";

/**
 * Issue #795 (epic #787): who has a referral link, what an application with a code becomes, and which referral a player came from. D1 only.
 * The rewards (#796) read `referralOfSubmission` and the rows of `referral_applications`; the admin page (#797) reads the same rows with `rejected_reason`.
 */

/** Every contact the account's login or registrations point at, current or not: whose email or phone is "their own". `?1` is the account. */
const LINKED_CONTACTS = `SELECT contact_id FROM player_account_contacts WHERE account_id = ?1
  UNION SELECT ghl_contact_id FROM onboarding_submissions WHERE player_account_id = ?1 AND ghl_contact_id IS NOT NULL`;
const CONTACT_PHONE = referralPhoneSql("CASE WHEN json_valid(c.contact_json) THEN json_extract(c.contact_json, '$.phone') END");

/**
 * The account's one contact at the time `?2`, in the order of `ownContactId`: the newest registration's, or the login link when that registration has none; never an older
 * registration's. `?1` is the account.
 */
const REFERRER_CONTACT = `coalesce((SELECT s.ghl_contact_id FROM onboarding_submissions s WHERE s.player_account_id = ?1 AND datetime(s.created_at) <= datetime(?2) ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1),
  (SELECT l.contact_id FROM player_account_contacts l WHERE l.account_id = ?1))`;
/**
 * The contact's status at the time `?2`: what the first change after it changed from, else today's. The changes are the staff's (`audit_events`, `runPlayerWorkflow`) and GHL's
 * (`player_status_events`). NULL when the portal did not have the contact yet.
 */
const STATUS_THEN = `CASE WHEN datetime(c.created_at) <= datetime(?2) THEN coalesce((SELECT e.was FROM (
    SELECT created_at, from_status AS was FROM player_status_events WHERE contact_id = c.contact_id
    UNION ALL SELECT created_at, json_extract(metadata_json, '$.from') FROM audit_events
      WHERE action IN (${WORKFLOW_ACTIONS.map(action => `'player.${action}'`).join(", ")}) AND json_valid(metadata_json) AND json_extract(metadata_json, '$.contactId') = c.contact_id
  ) e WHERE datetime(e.created_at) > datetime(?2) AND e.was IS NOT NULL ORDER BY datetime(e.created_at) LIMIT 1), c.status) END`;
/** The account was not disabled at `?2`: it is not now, or an admin disabled it later. */
const ENABLED_THEN = `(a.status <> 'disabled' OR EXISTS (SELECT 1 FROM audit_events d WHERE d.affected_user_id = a.id AND d.action = 'user.updated' AND json_valid(d.metadata_json)
  AND json_extract(d.metadata_json, '$.status') = 'disabled' AND datetime(d.created_at) > datetime(?2)))`;

type Referrer = { status: ReferrerStatus; dateOfBirth: string | null };
/**
 * The account as a referrer at a time, or null when it was not one: a player account that was not disabled, whose one contact (with the account's email, as `resolveOwnContact`
 * checks) was Active or Completed. `history` false reads today's status, for the card.
 */
async function readReferrer(database: D1Database, accountId: string, at: string, history: boolean): Promise<Referrer | null> {
  const row = await database.prepare(`SELECT ${history ? STATUS_THEN : "c.status"} AS status, c.contact_json FROM account a JOIN player_contacts c ON c.contact_id = ${REFERRER_CONTACT}
    WHERE a.id = ?1 AND a.role = 'player' AND ${history ? ENABLED_THEN : "a.status <> 'disabled'"} AND lower(trim(c.email)) = lower(trim(a.email))`)
    .bind(accountId, at).first<{ status: string | null; contact_json: string }>();
  return row && isReferrerStatus(row.status) ? { status: row.status, dateOfBirth: birthDate(parseCopy(row.contact_json)?.dateOfBirth as string | number | null | undefined) } : null;
}

/** 18 or over on every date of birth the portal holds (the contact, the plan, the profile), and not marked as needing a guardian. */
async function isAdult(database: D1Database, accountId: string, referrer: Referrer, today: string): Promise<boolean> {
  const [plans, profile] = await Promise.all([
    database.prepare(`SELECT json_extract(p.profile_json, '$.dateOfBirth') AS born FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id
      WHERE s.player_account_id = ? AND json_valid(p.profile_json)`).bind(accountId).all<{ born: string | null }>(),
    database.prepare("SELECT date_of_birth, guardian_required FROM player_profiles WHERE user_id = ?").bind(accountId).first<{ date_of_birth: string; guardian_required: number }>(),
  ]);
  return profile?.guardian_required !== 1 && provenAdult([referrer.dateOfBirth, ...plans.results.map(row => row.born), profile?.date_of_birth], today);
}

/** The account's code, made the first time its link is shown and never changed. */
async function ensureCode(database: D1Database, accountId: string, now: string): Promise<string> {
  const read = () => database.prepare("SELECT code FROM referral_codes WHERE account_id = ?").bind(accountId).first<{ code: string }>();
  // A refused insert is another tab's code for this account (read below) or, very rarely, a code that is taken: then another one.
  for (let attempt = 0; attempt < 3; attempt++) {
    const found = await read();
    if (found) return found.code;
    await database.prepare("INSERT INTO referral_codes(account_id, code, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(accountId, newReferralCode(), now).run();
  }
  const made = await read();
  if (!made) throw new Error("no referral code");
  return made.code;
}

export type ReferralLink = { url: string; audience: "player" | "guardian" | "adult_child" };
/**
 * The link this viewer may share, or null. `viewer.id` is the player; a guardian acts with their own `actorId`. An Active or Completed player gets it themselves only when they are
 * 18 or over; under 18 (or with no date of birth on record) only the guardian gets it, and the player's page receives nothing.
 */
export async function referralLink(deps: { database: D1Database; baseUrl: string; today: string; now: string }, viewer: { id: string; actorId?: string }): Promise<ReferralLink | null> {
  const referrer = await readReferrer(deps.database, viewer.id, deps.now, false);
  if (!referrer) return null;
  const adult = await isAdult(deps.database, viewer.id, referrer, deps.today), guardian = actsAsGuardian(viewer);
  if (!adult && !guardian) return null;
  return { url: referralUrl(deps.baseUrl, await ensureCode(deps.database, viewer.id, deps.now)), audience: !guardian ? "player" : adult ? "adult_child" : "guardian" };
}

/** A contact GHL added longer than this before the submission was a lead before it applied. The form itself adds a new friend's contact, at most minutes before it is sent. */
export const LEAD_GRACE_MS = 5 * 60_000;

/** `submittedAt`: when GHL received the form (ISO). `addedAt`: GHL's `dateAdded` of the contact. */
export type ReferredApplication = { contactId: string; code: string; email: string | null; phone: string | null; submittedAt: string; addedAt: string | undefined };

export const applicationRecorded = async (database: D1Database, contactId: string, code: string) =>
  !!await database.prepare("SELECT 1 FROM referral_applications WHERE ghl_contact_id = ? AND code = ?").bind(contactId, code).first();

/** The person of `?4` (contact), `?5` (email) or `?6` (phone), on a row whose code a player has: such a row is a used link, credited or not. */
const SAME_FRIEND = "r.rejected_reason IS NOT 'unknown_code' AND (r.ghl_contact_id = ?4 OR r.email = ?5 OR r.phone = ?6)";
/**
 * Records an application that carries a code, attributed to the code's player or kept with the reason it is not, as things were when the friend submitted it. The same contact and
 * code again changes nothing. Never logs or returns who referred whom.
 * The first link wins by the time of submission: the check for an earlier link is inside the insert, so two notices at the same moment cannot both pass it, and a link that turns
 * out to be earlier than the credited one (its notice came late) takes the credit back in the same transaction.
 */
export async function recordReferredApplication(database: D1Database, application: ReferredApplication): Promise<void> {
  const { contactId, code, submittedAt } = application, email = referralEmail(application.email), phone = referralPhone(application.phone);
  if (await applicationRecorded(database, contactId, code)) return;
  const referrerId = (await database.prepare("SELECT account_id FROM referral_codes WHERE code = ?").bind(code).first<{ account_id: string }>())?.account_id ?? null;
  const reason = referrerId === null ? "unknown_code" : await rejection(database, { ...application, referrerId, email, phone });
  const values = [crypto.randomUUID(), code, referrerId, contactId, email, phone, submittedAt];
  const insert = database.prepare(`INSERT INTO referral_applications(id, code, referrer_account_id, ghl_contact_id, email, phone, applied_at, rejected_reason)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, CASE WHEN ?8 IN ('unknown_code', 'own_link') THEN ?8 WHEN EXISTS (SELECT 1 FROM referral_applications r WHERE ${SAME_FRIEND} AND r.applied_at <= ?7) THEN 'earlier_link' ELSE ?8 END
    WHERE true ON CONFLICT (ghl_contact_id, code) DO NOTHING`).bind(...values, reason);
  if (reason === "unknown_code") { await insert.run(); return; }
  await database.batch([
    database.prepare(`UPDATE referral_applications AS r SET rejected_reason = 'earlier_link' WHERE r.rejected_reason IS NULL AND ${SAME_FRIEND} AND r.applied_at > ?7
      AND NOT EXISTS (SELECT 1 FROM referral_applications d WHERE d.ghl_contact_id = ?4 AND d.code = ?2)`).bind(...values),
    insert,
  ]);
}

async function rejection(database: D1Database, friend: ReferredApplication & { referrerId: string }): Promise<ReferralRejection | null> {
  const { submittedAt } = friend;
  const known = await database.prepare(`SELECT
      (EXISTS (SELECT 1 FROM account a WHERE (a.id = ?1 OR a.id IN (SELECT parent_account_id FROM parent_links WHERE player_account_id = ?1)) AND lower(trim(a.email)) = ?3)
        OR EXISTS (SELECT 1 FROM player_contacts c WHERE c.contact_id IN (${LINKED_CONTACTS}) AND (c.contact_id = ?2 OR lower(trim(c.email)) = ?3 OR ${CONTACT_PHONE} = ?4))
        OR EXISTS (SELECT 1 FROM guardian_contacts g JOIN player_profiles p ON p.id = g.player_profile_id WHERE p.user_id = ?1 AND (lower(trim(g.email)) = ?3 OR ${referralPhoneSql("g.phone")} = ?4))) AS own,
      (EXISTS (SELECT 1 FROM account a WHERE a.role = 'player' AND lower(trim(a.email)) = ?3 AND datetime(a.createdAt) <= datetime(?5))
        OR EXISTS (SELECT 1 FROM player_contacts c WHERE (c.contact_id = ?2 OR lower(trim(c.email)) = ?3 OR ${CONTACT_PHONE} = ?4) AND datetime(c.created_at) <= datetime(?5))
        OR EXISTS (SELECT 1 FROM onboarding_submissions s WHERE (s.ghl_contact_id = ?2 OR lower(trim(s.player_email)) = ?3) AND datetime(s.created_at) <= datetime(?5))) AS player`)
    .bind(friend.referrerId, friend.contactId, friend.email, friend.phone, submittedAt).first<{ own: number; player: number }>();
  if (known?.own) return "own_link";
  if (known?.player || await registeredPhone(database, friend.phone, submittedAt)) return "existing_player";
  if (!(Date.parse(friend.addedAt ?? "") >= Date.parse(submittedAt) - LEAD_GRACE_MS)) return "existing_lead";
  return await readReferrer(database, friend.referrerId, submittedAt, true) ? null : "referrer_not_eligible";
}

/** Whether a registration was made with this WhatsApp number by then. The number is stored as a country and a national part, so SQL narrows the rows and `whatsappNumber` decides. */
async function registeredPhone(database: D1Database, phone: string | null, at: string): Promise<boolean> {
  if (!phone) return false;
  const national = referralPhoneSql("json_extract(answers_json, '$.whatsappNational')");
  const { results } = await database.prepare(`SELECT answers_json FROM onboarding_submissions WHERE json_valid(answers_json) AND datetime(created_at) <= datetime(?2) AND length(${national}) >= 5 AND substr(?1, -length(${national})) = ${national}`)
    .bind(phone, at).all<{ answers_json: string }>();
  return results.some(row => {
    const answers = withDefaults(JSON.parse(row.answers_json) as Parameters<typeof withDefaults>[0]);
    // The national part may be typed with its trunk 0.
    return referralPhone(whatsappNumber({ ...answers, whatsappNational: answers.whatsappNational.replace(/^[\s(]*0+/, "") })) === phone;
  });
}

export type PlayerReferral = { id: string; referrerAccountId: string; appliedAt: string };
/**
 * The attributed referral behind a registration, and so behind its plan and payments (`payment_plans` and `plan_payments` are keyed by the submission): by the GHL contact the friend
 * applied as (linked to the registration, or the lead the closer picked), else by the email. Read, not copied, so it holds from the first save to the last payment.
 */
export async function referralOfSubmission(database: D1Database, submissionId: string): Promise<PlayerReferral | null> {
  return database.prepare(`SELECT r.id, r.referrer_account_id AS referrerAccountId, r.applied_at AS appliedAt
    FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id
    JOIN referral_applications r ON r.rejected_reason IS NULL AND (r.ghl_contact_id IN (s.ghl_contact_id, p.lead_contact_id) OR r.email = lower(trim(s.player_email)))
    WHERE s.id = ? ORDER BY r.ghl_contact_id IN (s.ghl_contact_id, p.lead_contact_id) DESC, r.applied_at LIMIT 1`).bind(submissionId).first<PlayerReferral>();
}

export type AdminReferral = { referrer: string; referrerContactId: string | null; appliedAt: string };
/** Who referred the player of this contact, for Player Detail. Admins only: the caller checks `players.list`. */
export async function adminReferral(database: D1Database, contactId: string): Promise<AdminReferral | null> {
  return database.prepare(`SELECT a.name AS referrer, (SELECT contact_id FROM player_account_contacts WHERE account_id = a.id
      UNION ALL SELECT * FROM (SELECT ghl_contact_id FROM onboarding_submissions WHERE player_account_id = a.id AND ghl_contact_id IS NOT NULL ORDER BY submitted_at DESC LIMIT 1) LIMIT 1) AS referrerContactId,
      r.applied_at AS appliedAt
    FROM referral_applications r JOIN account a ON a.id = r.referrer_account_id
    WHERE r.rejected_reason IS NULL AND (r.ghl_contact_id = ?1 OR r.email IN (SELECT lower(trim(email)) FROM player_contacts WHERE contact_id = ?1
      UNION SELECT lower(trim(player_email)) FROM onboarding_submissions WHERE ghl_contact_id = ?1))
    ORDER BY r.ghl_contact_id = ?1 DESC, r.applied_at LIMIT 1`).bind(contactId).first<AdminReferral>();
}

/** The applications of these contacts (`ownership` in privacy.ts says which are the player's), without who referred them: the privacy export. */
export async function exportReferrals(database: D1Database, contactIds: readonly string[]): Promise<{ email: string | null; phone: string | null; appliedAt: string }[]> {
  return (await database.prepare("SELECT email, phone, applied_at AS appliedAt FROM referral_applications WHERE ghl_contact_id IN (SELECT value FROM json_each(?)) ORDER BY applied_at")
    .bind(JSON.stringify(contactIds)).all<{ email: string | null; phone: string | null; appliedAt: string }>()).results;
}
/** "Anonymise player": the friend's own email and phone leave their applications; the code, the referrer and the time stay (the rewards need them). */
export const anonymiseReferrals = (database: D1Database, contactIds: readonly string[]) =>
  database.prepare("UPDATE referral_applications SET email = NULL, phone = NULL WHERE ghl_contact_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(contactIds));
