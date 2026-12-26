import { newReferralCode, provenAdult, referralEmail, referralPhone, referralUrl, samePhone } from "@/lib/referral";
import type { ReferralRejection } from "@/lib/referral";
import { whatsappNumber } from "@/lib/onboarding";
import { actsAsGuardian } from "@/lib/portal-context";
import { parseCopy } from "@/lib/ghl-contact";
import { WORKFLOW_ACTIONS, birthDate } from "@/lib/players";
import { contactAnonymisedSql } from "./anonymised-contact";

/**
 * Issue #795 (epic #787): who has a referral link, what an application with a code becomes, and which referral a player came from. D1 only.
 * The rewards (#796) read `referralOfSubmission` and the rows of `referral_applications`; the admin page (#797) reads the same rows with `rejected_reason`.
 */

/** Every contact the account's login or registrations point at, current or not: whose email or phone is "their own". `?1` is the account. */
const LINKED_CONTACTS = `SELECT contact_id FROM player_account_contacts WHERE account_id = ?1
  UNION SELECT ghl_contact_id FROM onboarding_submissions WHERE player_account_id = ?1 AND ghl_contact_id IS NOT NULL`;

/** An account's one contact at a time, in the order of `ownContactId`: the newest registration's, or the login link when that one has none; never an older registration's. */
const contactAt = (account: string, at: string) => `coalesce((SELECT s.ghl_contact_id FROM onboarding_submissions s WHERE s.player_account_id = ${account} AND datetime(s.created_at) <= datetime(${at})
  ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1), (SELECT l.contact_id FROM player_account_contacts l WHERE l.account_id = ${account}))`;
/**
 * The contact's status at the time `?2`: what the first change after it changed from, else today's. The changes are the staff's (`audit_events`, `runPlayerWorkflow`) and GHL's
 * (`player_status_events`). The audit has whole seconds, so a change in the submission's own second counts as after it, and changes in one second are ordered staff first, then GHL.
 * NULL when the portal did not have the contact yet.
 */
const STATUS_CHANGES = `SELECT created_at, from_status AS was, to_status AS became, 1 AS ghl, rowid AS nr FROM player_status_events WHERE contact_id = c.contact_id
    UNION ALL SELECT created_at, json_extract(metadata_json, '$.from'), json_extract(metadata_json, '$.to'), 0, rowid FROM audit_events
      WHERE action IN (${WORKFLOW_ACTIONS.map(action => `'player.${action}'`).join(", ")}) AND json_valid(metadata_json) AND json_extract(metadata_json, '$.contactId') = c.contact_id`;
const firstChange = (column: "was" | "became", where: string) => `(SELECT e.${column} FROM (${STATUS_CHANGES}) e WHERE datetime(e.created_at) >= datetime(?2) AND ${where} ORDER BY datetime(e.created_at), e.ghl, e.created_at, e.nr LIMIT 1)`;
const STATUS_THEN = `CASE WHEN datetime(c.created_at) <= datetime(?2) THEN coalesce(${firstChange("was", "e.was IS NOT NULL")}, c.status) END`;
/** The account's status at `?2`, by the same rule: the last one an admin set before it. None before but one after: it was not disabled yet. None at all: today's. */
const accountAudit = (when: string) => `FROM audit_events d WHERE d.affected_user_id = a.id AND d.action = 'user.updated' AND json_valid(d.metadata_json)
  AND json_extract(d.metadata_json, '$.status') IS NOT NULL AND datetime(d.created_at) ${when} datetime(?2)`;
const ENABLED_THEN = `coalesce((SELECT json_extract(d.metadata_json, '$.status') ${accountAudit("<")} ORDER BY datetime(d.created_at) DESC, d.rowid DESC LIMIT 1),
  (SELECT 'active' ${accountAudit(">=")} LIMIT 1), a.status) <> 'disabled'`;

/**
 * The account as a referrer at a time, or null when it was not one: a player account that was not disabled, whose one contact (with the account's email, as `resolveOwnContact`
 * checks) was Active or Completed. `history` false reads today's status, for the card.
 */
const readReferrer = (database: D1Database, accountId: string, at: string, history: boolean) =>
  database.prepare(`SELECT c.contact_json FROM account a JOIN player_contacts c ON c.contact_id = ${contactAt("?1", "?2")}
    WHERE a.id = ?1 AND a.role = 'player' AND ${history ? ENABLED_THEN : "a.status <> 'disabled'"} AND lower(trim(c.email)) = lower(trim(a.email)) AND ${history ? STATUS_THEN : "c.status"} IN ('active', 'completed')`)
    .bind(accountId, at).first<string>("contact_json");

/** 18 or over on every date of birth the portal holds (the contact, the plan, the profile), and not marked as needing a guardian. */
async function isAdult(database: D1Database, accountId: string, contactJson: string | null, today: string): Promise<boolean> {
  const { results } = await database.prepare(`SELECT json_extract(p.profile_json, '$.dateOfBirth') AS born, 0 AS minor FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id
      WHERE s.player_account_id = ?1 AND json_valid(p.profile_json)
    UNION ALL SELECT date_of_birth, guardian_required FROM player_profiles WHERE user_id = ?1`).bind(accountId).all<{ born: string | null; minor: number }>();
  return !results.some(row => row.minor) && provenAdult([birthDate(parseCopy(contactJson)?.dateOfBirth as string | number | null | undefined), ...results.map(row => row.born)], today);
}

/** Issue #791: the player is proven to be 18 or over at `now`, by the rule above, on the same contact as the referral link (its email is the account's). No date of birth: not proven. */
export async function provenAdultAccount(database: D1Database, accountId: string, now: string, today: string): Promise<boolean> {
  const contactJson = await database.prepare(`SELECT c.contact_json FROM account a JOIN player_contacts c ON c.contact_id = ${contactAt("?1", "?2")}
    WHERE a.id = ?1 AND lower(trim(c.email)) = lower(trim(a.email))`).bind(accountId, now).first<string>("contact_json");
  return isAdult(database, accountId, contactJson, today);
}

/**
 * Issue #796: the account as the referrer of a friend who paid in full at `at`: its status then, by the history above (null when the portal had no contact of its own for it), and
 * whether it was proven to be 18 or over that day.
 */
export async function referrerAt(database: D1Database, accountId: string, at: string): Promise<{ status: string | null; adult: boolean }> {
  const row = await database.prepare(`SELECT c.contact_json, ${STATUS_THEN} AS status FROM account a JOIN player_contacts c ON c.contact_id = ${contactAt("?1", "?2")}
    WHERE a.id = ?1 AND lower(trim(c.email)) = lower(trim(a.email))`).bind(accountId, at).first<{ contact_json: string; status: string | null }>();
  return { status: row?.status ?? null, adult: await isAdult(database, accountId, row?.contact_json ?? "{}", at.slice(0, 10)) };
}
/** Issue #796: the first of Active and Completed that the account became from `after` on, or is today when no change says so. Null while it is neither: a held reward stays held. */
export const statusReturnedTo = (database: D1Database, accountId: string, after: string) =>
  database.prepare(`SELECT coalesce(${firstChange("became", "e.became IN ('active', 'completed')")}, iif(c.status IN ('active', 'completed'), c.status, NULL)) AS status
    FROM account a JOIN player_contacts c ON c.contact_id = ${contactAt("?1", "'9999-12-31'")} WHERE a.id = ?1 AND lower(trim(c.email)) = lower(trim(a.email))`).bind(accountId, after).first<string>("status");

/** The account's code, made the first time its link is shown and never changed. Two tabs at once: the second insert is refused and both read the first code. */
async function ensureCode(database: D1Database, accountId: string, now: string): Promise<string> {
  const read = () => database.prepare("SELECT code FROM referral_codes WHERE account_id = ?").bind(accountId).first<string>("code");
  const found = await read();
  if (!found) await database.prepare("INSERT INTO referral_codes(account_id, code, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(accountId, newReferralCode(), now).run();
  const code = found ?? await read();
  if (!code) throw new Error("no referral code");
  return code;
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

/**
 * One form submission with a code. `id`: GHL's submission ID. `submittedAt`: when GHL received the form (ISO). `addedAt`: GHL's `dateAdded` of the contact.
 * `appliedBefore`: the contact sent the form without a code before this one. */
export type ReferredApplication = { id: string; contactId: string; code: string; email: string | null; phone: string | null; submittedAt: string; addedAt: string; appliedBefore: boolean };

export const applicationRecorded = async (database: D1Database, contactId: string, code: string) =>
  !!await database.prepare("SELECT 1 FROM referral_applications WHERE ghl_contact_id = ? AND code = ? LIMIT 1").bind(contactId, code).first();

/**
 * Records a submission, attributed to the code's player or kept with the reason it is not, as things were when the friend submitted it. Written once: the same submission again
 * changes nothing. Never logs or returns who referred whom.
 * The first link wins, and credit never moves: `earlier_link` when a row of the same friend (contact, email or phone, with a code a player has) was submitted before this one or
 * already has the credit. The check is inside the insert, so two notices at the same moment cannot both pass it.
 * A player who was anonymised before their submission arrived is recognised by the GHL contact, because nothing else of them is left to compare: their own contact or picked lead, or,
 * for a submission from before the anonymisation, any contact they had, shared or not. Its email and phone are not stored.
 */
export async function recordReferredApplication(database: D1Database, application: ReferredApplication): Promise<void> {
  const { id, contactId, code, submittedAt } = application, email = referralEmail(application.email), phone = referralPhone(application.phone);
  const referrerId = await database.prepare("SELECT account_id FROM referral_codes WHERE code = ?").bind(code).first<string>("account_id");
  const reason = referrerId === null ? "unknown_code" : await rejection(database, { ...application, referrerId, email, phone });
  await database.prepare(`WITH gone(yes) AS (SELECT ${contactAnonymisedSql("?4", "coalesce(?5, '')")} OR EXISTS (SELECT 1 FROM deletion_requests x WHERE x.status = 'anonymised' AND (?4 IN (${ownLeadsSql("x.account_id")})
        OR (?7 < x.handled_at AND (?4 IN (SELECT l.contact_id FROM player_account_contacts l WHERE l.account_id = x.account_id)
          OR EXISTS (SELECT 1 FROM onboarding_submissions o LEFT JOIN payment_plans op ON op.submission_id = o.id WHERE o.player_account_id = x.account_id AND ?4 IN (o.ghl_contact_id, op.lead_contact_id)))))))
    INSERT INTO referral_applications(id, code, referrer_account_id, ghl_contact_id, email, phone, applied_at, rejected_reason)
    SELECT ?1, ?2, ?3, ?4, iif(gone.yes, NULL, ?5), iif(gone.yes, NULL, ?6), ?7, CASE WHEN ?8 IN ('unknown_code', 'own_link') THEN ?8
      WHEN EXISTS (SELECT 1 FROM referral_applications r WHERE r.rejected_reason IS NOT 'unknown_code' AND (r.ghl_contact_id = ?4 OR r.email = ?5 OR r.phone = ?6
          OR (min(length(r.phone), length(?6)) >= 8 AND (substr(r.phone, -length(?6)) = ?6 OR substr(?6, -length(r.phone)) = r.phone)))
        AND (r.applied_at <= ?7 OR r.rejected_reason IS NULL)) THEN 'earlier_link' ELSE ?8 END
    FROM gone WHERE true ON CONFLICT (id) DO NOTHING`).bind(id, code, referrerId, contactId, email, phone, submittedAt, reason).run();
}

const jsonText = (column: string, key: string) => `CAST(iif(json_valid(${column}), json_extract(${column}, '$.${key}'), NULL) AS TEXT)`;
/** What the portal knows of one person: `own` the referrer or their guardian, `player` a player it had by the time of the submission. */
type Known = { contact: string | null; email: string | null; phone: string | null; country: string | null; own: number; player: number };
/** Everybody is read and compared here, not in SQL, because SQL cannot strip what people type in a phone number. It runs once for each new submission. */
async function rejection(database: D1Database, friend: ReferredApplication & { referrerId: string }): Promise<ReferralRejection | null> {
  const { results } = await database.prepare(`SELECT NULL AS contact, a.email, NULL AS phone, NULL AS country,
      a.id = ?1 OR a.id IN (SELECT parent_account_id FROM parent_links WHERE player_account_id = ?1) AS own, a.role = 'player' AND datetime(a.createdAt) <= datetime(?2) AS player FROM account a
    UNION ALL SELECT c.contact_id, c.email, ${jsonText("c.contact_json", "phone")}, NULL, c.contact_id IN (${LINKED_CONTACTS}), datetime(c.created_at) <= datetime(?2) FROM player_contacts c
    UNION ALL SELECT NULL, g.email, g.phone, NULL, 1, 0 FROM guardian_contacts g JOIN player_profiles p ON p.id = g.player_profile_id WHERE p.user_id = ?1
    UNION ALL SELECT s.ghl_contact_id, s.player_email, ${jsonText("s.answers_json", "whatsappNational")}, ${jsonText("s.answers_json", "phoneCountry")}, s.player_account_id IS ?1, datetime(s.created_at) <= datetime(?2)
      FROM onboarding_submissions s`).bind(friend.referrerId, friend.submittedAt).all<Known>();
  // A registration has the country apart, and its national part may have the trunk 0, which `referralPhone` drops.
  const phoneOf = ({ phone, country }: Known) => referralPhone(country ? whatsappNumber({ phoneCountry: country, whatsappNational: referralPhone(phone) ?? "" }) : phone);
  const known = results.filter(row => row.contact === friend.contactId || (friend.email && referralEmail(row.email) === friend.email) || (friend.phone && samePhone(phoneOf(row) ?? "", friend.phone)));
  if (known.some(row => row.own)) return "own_link";
  if (known.some(row => row.player)) return "existing_player";
  if (friend.appliedBefore || Date.parse(friend.addedAt) < Date.parse(friend.submittedAt) - LEAD_GRACE_MS) return "existing_lead";
  return await readReferrer(database, friend.referrerId, friend.submittedAt, true) ? null : "referrer_not_eligible";
}

/** `emailMatches` false: found by the GHL contact alone, which siblings can share (or the player was anonymised), so an admin confirms a reward first (#796). */
export type PlayerReferral = { id: string; referrerAccountId: string; appliedAt: string; emailMatches: boolean };
/**
 * The attributed referral behind a registration, and so behind its plan and payments (`payment_plans` and `plan_payments` are keyed by the submission): by the registration's email,
 * else by the GHL contact the friend applied as (linked to the registration, or the lead the closer picked). Not by a contact that has an application with the registration's email
 * that was not attributed: that is this friend's own. Read, not copied, so it holds from the first save to the last payment.
 */
export async function referralOfSubmission(database: D1Database, submissionId: string): Promise<PlayerReferral | null> {
  const found = await database.prepare(`SELECT r.id, r.referrer_account_id AS referrerAccountId, r.applied_at AS appliedAt, r.email IS lower(trim(s.player_email)) AS emailMatches
    FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id
    JOIN referral_applications r ON r.rejected_reason IS NULL AND (r.email = lower(trim(s.player_email)) OR (r.ghl_contact_id IN (s.ghl_contact_id, p.lead_contact_id)
      AND NOT EXISTS (SELECT 1 FROM referral_applications o WHERE o.ghl_contact_id = r.ghl_contact_id AND o.email = lower(trim(s.player_email)) AND o.rejected_reason IS NOT NULL)))
    WHERE s.id = ? ORDER BY emailMatches DESC, r.applied_at LIMIT 1`).bind(submissionId).first<Omit<PlayerReferral, "emailMatches"> & { emailMatches: number }>();
  return found && { ...found, emailMatches: found.emailMatches === 1 };
}

/** `emailMatches` false: found by the GHL contact alone, which a family can share. */
export type AdminReferral = { referrerAccountId: string; referrer: string; referrerContactId: string | null; appliedAt: string; emailMatches: boolean };
/**
 * Who referred the player of this contact, for Player Detail. Admins only: the caller checks `players.list`. As `referralOfSubmission` does, the player's own email comes before the contact, and a contact
 * that has an application with that email that was not attributed gives none. The player: the contact's email, the account that has it, the account linked to the contact (its email can be the corrected
 * one) unless the contact's email is somebody else's, the same for an account linked only by its registration on the contact when that is the only player on it, and those accounts' registrations; for a contact with none of these, its newest registration. So a sibling registered on a shared contact, or who applied with it, never shows their referrer here.
 */
export async function adminReferral(database: D1Database, contactId: string): Promise<AdminReferral | null> {
  const row = await database.prepare(`WITH stated(email) AS (SELECT lower(trim(email)) FROM player_contacts WHERE contact_id = ?1 AND trim(coalesce(email, '')) <> ''),
      linked(account_id) AS (SELECT account_id FROM player_account_contacts WHERE contact_id = ?1 UNION SELECT s.player_account_id FROM onboarding_submissions s WHERE s.ghl_contact_id = ?1 AND s.player_account_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM player_account_contacts WHERE contact_id = ?1 AND account_id <> s.player_account_id)
        AND NOT EXISTS (SELECT 1 FROM onboarding_submissions x WHERE x.ghl_contact_id = ?1 AND (x.player_account_id <> s.player_account_id OR (x.player_account_id IS NULL AND lower(trim(x.player_email)) <> lower(trim(s.player_email)))))),
      me(id, email) AS (SELECT id, lower(trim(email)) FROM account WHERE role = 'player' AND (lower(trim(email)) IN (SELECT email FROM stated) OR id IN (SELECT l.account_id FROM linked l
        WHERE NOT EXISTS (SELECT 1 FROM stated WHERE email IN (SELECT lower(trim(o.email)) FROM account o WHERE o.role = 'player' AND o.id <> l.account_id
          UNION ALL SELECT lower(trim(player_email)) FROM onboarding_submissions WHERE player_account_id IS NOT l.account_id UNION ALL SELECT email FROM referral_applications))))),
      known(email) AS (SELECT email FROM stated UNION SELECT email FROM me UNION SELECT lower(trim(player_email)) FROM onboarding_submissions WHERE player_account_id IN (SELECT id FROM me)),
      mine(email) AS (SELECT email FROM known UNION SELECT * FROM (SELECT lower(trim(player_email)) FROM onboarding_submissions WHERE ghl_contact_id = ?1 AND NOT EXISTS (SELECT 1 FROM known) ORDER BY submitted_at DESC, rowid DESC LIMIT 1)),
      reached(contact_id) AS (SELECT ?1 UNION SELECT p.lead_contact_id FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE lower(trim(s.player_email)) IN (SELECT email FROM mine) AND p.lead_contact_id IS NOT NULL)
    SELECT a.id AS referrerAccountId, a.name AS referrer, ${contactAt("a.id", "'9999-12-31'")} AS referrerContactId, r.applied_at AS appliedAt, coalesce(r.email IN (SELECT email FROM mine), 0) AS emailMatches
    FROM referral_applications r JOIN account a ON a.id = r.referrer_account_id
    WHERE r.rejected_reason IS NULL AND (r.email IN (SELECT email FROM mine) OR (r.ghl_contact_id IN (SELECT contact_id FROM reached)
      AND NOT EXISTS (SELECT 1 FROM referral_applications o WHERE o.ghl_contact_id = r.ghl_contact_id AND o.email IN (SELECT email FROM mine) AND o.rejected_reason IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM onboarding_submissions x WHERE lower(trim(x.player_email)) = r.email)))
    ORDER BY emailMatches DESC, r.applied_at LIMIT 1`).bind(contactId).first<Omit<AdminReferral, "emailMatches"> & { emailMatches: number }>();
  return row && { ...row, emailMatches: row.emailMatches === 1 };
}

/**
 * The leads the closer picked for an account's registrations (the contact the friend applied as, whatever email was typed later), unless another player claims the contact: by its
 * login link, a registration or its plan's lead, or the contact's stored email. `account` is an SQL expression.
 */
export const ownLeadsSql = (account: string) => `SELECT p.lead_contact_id AS contact_id FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id JOIN account me ON me.id = s.player_account_id
  WHERE s.player_account_id = ${account} AND p.lead_contact_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM player_account_contacts l WHERE l.contact_id = p.lead_contact_id AND l.account_id <> me.id)
    AND NOT EXISTS (SELECT 1 FROM onboarding_submissions o LEFT JOIN payment_plans op ON op.submission_id = o.id WHERE p.lead_contact_id IN (o.ghl_contact_id, op.lead_contact_id)
      AND (o.player_account_id <> me.id OR (o.player_account_id IS NULL AND lower(trim(o.player_email)) <> lower(trim(me.email)))))
    AND NOT EXISTS (SELECT 1 FROM player_contacts c JOIN account a ON a.role = 'player' AND a.id <> me.id AND lower(trim(a.email)) = lower(trim(c.email)) WHERE c.contact_id = p.lead_contact_id)`;

/**
 * The applications (`r`) of the player `?1`: with their login or a registration email that no other player has, on any contact; with no email, on a contact of their own (`?2`,
 * `ownership` in privacy.ts); or on a picked lead whose applications all have one email that no other player has: the friend mistyped it and the closer corrected it.
 */
const PLAYERS_ROWS = `(r.email IS NULL AND r.ghl_contact_id IN (SELECT value FROM json_each(?2)))
  OR (r.email NOT IN (SELECT lower(trim(email)) FROM account WHERE id <> ?1 UNION SELECT lower(trim(o.player_email)) FROM onboarding_submissions o JOIN account me ON me.id = ?1
      WHERE o.player_account_id <> ?1 OR (o.player_account_id IS NULL AND lower(trim(o.player_email)) <> lower(trim(me.email))))
    AND (r.email IN (SELECT lower(trim(email)) FROM account WHERE id = ?1 UNION SELECT lower(trim(player_email)) FROM onboarding_submissions WHERE player_account_id = ?1)
      OR (r.ghl_contact_id IN (${ownLeadsSql("?1")}) AND NOT EXISTS (SELECT 1 FROM referral_applications o WHERE o.ghl_contact_id = r.ghl_contact_id AND o.email <> r.email))))`;
/** The player's applications, without who referred them: the privacy export. */
export const exportReferrals = async (database: D1Database, accountId: string, contactIds: readonly string[]) =>
  (await database.prepare(`SELECT r.email, r.phone, r.applied_at AS appliedAt FROM referral_applications r WHERE ${PLAYERS_ROWS} ORDER BY r.applied_at`)
    .bind(accountId, JSON.stringify(contactIds)).all<{ email: string | null; phone: string | null; appliedAt: string }>()).results;
/** "Anonymise player": the friend's own email and phone leave their applications; the code, the referrer and the time stay (the rewards need them). */
export const anonymiseReferrals = (database: D1Database, accountId: string, contactIds: readonly string[]) =>
  database.prepare(`UPDATE referral_applications AS r SET email = NULL, phone = NULL WHERE ${PLAYERS_ROWS}`).bind(accountId, JSON.stringify(contactIds));
