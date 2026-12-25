import { newReferralCode, isReferrerStatus, provenAdult, referralEmail, referralPhone, referralUrl } from "@/lib/referral";
import type { ReferralRejection, ReferrerStatus } from "@/lib/referral";
import { whatsappNumber, withDefaults } from "@/lib/onboarding";
import { actsAsGuardian } from "@/lib/portal-context";
import { parseCopy } from "@/lib/ghl-contact";
import { birthDate } from "@/lib/players";

/**
 * Issue #795 (epic #787): who has a referral link, what an application with a code becomes, and which referral a player came from. D1 only.
 * The rewards (#796) read `referralOfSubmission` and the rows of `referral_applications`; the admin page (#797) reads the same rows with `rejected_reason`.
 */

/** Every contact the account's login or registrations point at. `?1` is the account. */
const LINKED_CONTACTS = `SELECT contact_id FROM player_account_contacts WHERE account_id = ?1
  UNION SELECT ghl_contact_id FROM onboarding_submissions WHERE player_account_id = ?1 AND ghl_contact_id IS NOT NULL`;
const digits = (column: string) => [" ", "-", "(", ")", ".", "+"].reduce((sql, char) => `replace(${sql}, '${char}', '')`, column);
const CONTACT_PHONE = digits("CASE WHEN json_valid(c.contact_json) THEN coalesce(json_extract(c.contact_json, '$.phone'), '') ELSE '' END");

type Referrer = { status: ReferrerStatus; datesOfBirth: string[] };
/**
 * The account as a referrer, or null when it is not one now: a player account that is not disabled, with its own contact (the contact's email is the account's, as
 * `resolveOwnContact` checks) Active or Completed.
 */
async function readReferrer(database: D1Database, accountId: string): Promise<Referrer | null> {
  const { results } = await database.prepare(`SELECT c.status, c.contact_json FROM player_contacts c JOIN account a ON a.id = ?1
    WHERE a.role = 'player' AND a.status <> 'disabled' AND c.contact_id IN (${LINKED_CONTACTS}) AND lower(trim(c.email)) = lower(trim(a.email))`)
    .bind(accountId).all<{ status: string; contact_json: string }>();
  const status = results.map(row => row.status).find(isReferrerStatus);
  return status ? { status, datesOfBirth: results.map(row => birthDate(parseCopy(row.contact_json)?.dateOfBirth as string | number | null | undefined)).filter(date => date !== null) } : null;
}

/** 18 or over on every date of birth the portal holds (the contact, the plan, the profile), and not marked as needing a guardian. */
async function isAdult(database: D1Database, accountId: string, referrer: Referrer, today: string): Promise<boolean> {
  const [plans, profile] = await Promise.all([
    database.prepare(`SELECT json_extract(p.profile_json, '$.dateOfBirth') AS born FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id
      WHERE s.player_account_id = ? AND json_valid(p.profile_json)`).bind(accountId).all<{ born: string | null }>(),
    database.prepare("SELECT date_of_birth, guardian_required FROM player_profiles WHERE user_id = ?").bind(accountId).first<{ date_of_birth: string; guardian_required: number }>(),
  ]);
  return profile?.guardian_required !== 1 && provenAdult([...referrer.datesOfBirth, ...plans.results.map(row => row.born), profile?.date_of_birth], today);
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
  const referrer = await readReferrer(deps.database, viewer.id);
  if (!referrer) return null;
  const adult = await isAdult(deps.database, viewer.id, referrer, deps.today), guardian = actsAsGuardian(viewer);
  if (!adult && !guardian) return null;
  return { url: referralUrl(deps.baseUrl, await ensureCode(deps.database, viewer.id, deps.now)), audience: !guardian ? "player" : adult ? "adult_child" : "guardian" };
}

/** A contact GHL added longer ago than this when its application arrives was a lead before it applied. GHL sends the notification within seconds of the form. */
export const NEW_CONTACT_MS = 60 * 60_000;

export type ReferredApplication = { contactId: string; code: string; email: string | null; phone: string | null; /** GHL's `dateAdded`. */ addedAt: string | undefined };

/**
 * Records an application that carries a code, attributed to the code's player or kept with the reason it is not. The same contact and code again (GHL sent it twice) changes
 * nothing. Never logs or returns who referred whom.
 */
export async function recordReferredApplication(database: D1Database, application: ReferredApplication, nowMs: number): Promise<void> {
  const { contactId, code } = application, email = referralEmail(application.email), phone = referralPhone(application.phone);
  if (await database.prepare("SELECT 1 FROM referral_applications WHERE ghl_contact_id = ? AND code = ?").bind(contactId, code).first()) return;
  const referrerId = (await database.prepare("SELECT account_id FROM referral_codes WHERE code = ?").bind(code).first<{ account_id: string }>())?.account_id ?? null;
  const insert = async (reason: ReferralRejection | null) => (await database.prepare(`INSERT INTO referral_applications(id, code, referrer_account_id, ghl_contact_id, email, phone, applied_at, rejected_reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`).bind(crypto.randomUUID(), code, referrerId, contactId, email, phone, new Date(nowMs).toISOString(), reason).run()).meta.changes === 1;
  const reason = referrerId === null ? "unknown_code" : await rejection(database, { referrerId, contactId, email, phone, addedAt: application.addedAt }, nowMs);
  // The unique indexes refuse a second attributed row: another link of the same person was recorded since the check above.
  if (!await insert(reason) && reason === null) await insert("earlier_link");
}

async function rejection(database: D1Database, friend: { referrerId: string; contactId: string; email: string | null; phone: string | null; addedAt: string | undefined }, nowMs: number): Promise<ReferralRejection | null> {
  const known = await database.prepare(`SELECT
      (EXISTS (SELECT 1 FROM account a WHERE (a.id = ?1 OR a.id IN (SELECT parent_account_id FROM parent_links WHERE player_account_id = ?1)) AND lower(trim(a.email)) = ?3)
        OR EXISTS (SELECT 1 FROM player_contacts c WHERE c.contact_id IN (${LINKED_CONTACTS}) AND (c.contact_id = ?2 OR lower(trim(c.email)) = ?3 OR ${CONTACT_PHONE} = ?4))
        OR EXISTS (SELECT 1 FROM guardian_contacts g JOIN player_profiles p ON p.id = g.player_profile_id WHERE p.user_id = ?1 AND (lower(trim(g.email)) = ?3 OR ${digits("coalesce(g.phone, '')")} = ?4))) AS own,
      EXISTS (SELECT 1 FROM referral_applications r WHERE r.rejected_reason IS NOT 'unknown_code' AND (r.ghl_contact_id = ?2 OR r.email = ?3 OR r.phone = ?4)) AS earlier,
      (EXISTS (SELECT 1 FROM account a WHERE a.role = 'player' AND lower(trim(a.email)) = ?3)
        OR EXISTS (SELECT 1 FROM player_contacts c WHERE c.contact_id = ?2 OR lower(trim(c.email)) = ?3 OR ${CONTACT_PHONE} = ?4)
        OR EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.ghl_contact_id = ?2 OR lower(trim(s.player_email)) = ?3)) AS player`)
    .bind(friend.referrerId, friend.contactId, friend.email, friend.phone).first<{ own: number; earlier: number; player: number }>();
  if (known?.own) return "own_link";
  if (known?.earlier) return "earlier_link";
  if (known?.player || await registeredPhone(database, friend.phone)) return "existing_player";
  const added = Date.parse(friend.addedAt ?? "");
  if (!(added >= nowMs - NEW_CONTACT_MS)) return "existing_lead";
  return await readReferrer(database, friend.referrerId) ? null : "referrer_not_eligible";
}

/** Whether a registration was made with this WhatsApp number. The number is stored as a country and a national part, so SQL narrows the rows and `whatsappNumber` decides. */
async function registeredPhone(database: D1Database, phone: string | null): Promise<boolean> {
  if (!phone) return false;
  const national = digits("json_extract(answers_json, '$.whatsappNational')");
  const { results } = await database.prepare(`SELECT answers_json FROM onboarding_submissions WHERE json_valid(answers_json) AND length(${national}) >= 5 AND substr(?, -length(${national})) = ${national}`)
    .bind(phone).all<{ answers_json: string }>();
  return results.some(row => referralPhone(whatsappNumber(withDefaults(JSON.parse(row.answers_json) as Parameters<typeof withDefaults>[0]))) === phone);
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

/** "Anonymise player": the friend's own email and phone leave their applications; the code, the referrer and the time stay (the rewards need them). Before the account's email is blanked. */
export const anonymiseReferrals = (database: D1Database, accountId: string) => database.prepare(`UPDATE referral_applications SET email = NULL, phone = NULL
  WHERE email = (SELECT lower(trim(email)) FROM account WHERE id = ?1) OR ghl_contact_id IN (${LINKED_CONTACTS})`).bind(accountId);
