/*
 * Issue #727, #749: the one rule for "this contact's player was anonymised". A CV reads as removed when this holds and the CV record has no file (a file attached again after
 * the anonymise is a real file). No import, so Player Detail and the video board can both use it without a cycle.
 */

/** The registrations (`s`) of a contact: the ones matched to it, and the ones not matched yet with the contact's email. `contact` and `email` (lower case) are SQL expressions. */
export const contactRegistrationsSql = (contact: string, email: string) => `(s.ghl_contact_id = ${contact} OR (s.ghl_contact_id IS NULL AND ${email} <> '' AND lower(s.player_email) = ${email}))`;

/**
 * SQL, true when the contact's player was anonymised, and this contact with them: the account of the newest registration that has one, else the login link's. Not when
 * somebody registered on the contact after that (the contact is theirs). A registration can be matched to a sibling's contact by guardian details, so the record must prove the
 * contact was the account's own; without proof the contact is as anybody else's. Proof is the login link, or the anonymise's own list of the contacts it left alone (`keptContacts`,
 * issue #722). An older event has no list: then, when no other login owns the contact, a new-flow registration (setup links only the picked lead or the player's own email) or a
 * CV record the player started (their CV writes check the contact's email; one staff attached, the only move from no CV to approved, does not count).
 * `contact` and `email` as above; they must not use the aliases of this query (s, dr, de, pl, kept, own, moved).
 */
export const contactAnonymisedSql = (contact: string, email: string) => `EXISTS (SELECT 1 FROM deletion_requests dr JOIN deletion_request_events de ON de.request_id = dr.id AND de.kind = 'anonymised'
  WHERE dr.status = 'anonymised'
    AND dr.account_id = COALESCE((SELECT s.player_account_id FROM onboarding_submissions s WHERE s.player_account_id <> '' AND ${contactRegistrationsSql(contact, email)} ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1),
      (SELECT pl.account_id FROM player_account_contacts pl WHERE pl.contact_id = ${contact}))
    AND dr.handled_at >= COALESCE((SELECT MAX(s.submitted_at) FROM onboarding_submissions s WHERE ${contactRegistrationsSql(contact, email)}), '')
    AND (EXISTS (SELECT 1 FROM player_account_contacts pl WHERE pl.contact_id = ${contact} AND pl.account_id = dr.account_id)
      OR CASE WHEN json_type(de.detail_json, '$.keptContacts') = 'array' THEN NOT EXISTS (SELECT 1 FROM json_each(de.detail_json, '$.keptContacts') kept WHERE kept.value = ${contact})
        ELSE NOT EXISTS (SELECT 1 FROM player_account_contacts pl WHERE pl.contact_id = ${contact}) AND (
          EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.ghl_contact_id = ${contact} AND s.player_account_id = dr.account_id AND s.flow_version = 2)
          OR EXISTS (SELECT 1 FROM player_cvs own WHERE own.contact_id = ${contact} AND own.player_account_id = dr.account_id
            AND NOT EXISTS (SELECT 1 FROM player_cv_events moved WHERE moved.contact_id = ${contact} AND moved.from_status = 'not_started' AND moved.to_status = 'approved'))) END))`;

/** SQL, true when the account itself was anonymised (Privacy). `account` is an SQL expression; it must not use the alias `ad`. */
export const anonymisedAccountSql = (account: string) => `EXISTS (SELECT 1 FROM deletion_requests ad WHERE ad.status = 'anonymised' AND ad.account_id = ${account})`;
export const accountAnonymised = async (database: D1Database, accountId: string): Promise<boolean> =>
  (await database.prepare(`SELECT ${anonymisedAccountSql("?")} AS gone`).bind(accountId).first<{ gone: number }>())?.gone === 1;
