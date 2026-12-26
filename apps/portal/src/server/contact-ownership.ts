/**
 * Issue #722: a registration matched by guardian email or phone points at a contact that may be a sibling's, and the match keeps the contact's own email. So a contact on
 * this account's registrations is its own only when this account has its login link, or no account has the login link and either the contact's stored email is this
 * account's (the email check of `resolveOwnContact`), or no copy of it is stored and no other player registered on it (another account, or a registration with no account
 * yet under another player email). A stored copy with a blank email (a phone-only contact; a match writes no email) is not provably the account's. Not `accountForContact`'s newest-registration fallback: the newest registration on a contact can be the guardian match itself.
 * The two parameters are the contact IDs (a JSON array) and the account ID.
 */
const OWN_CONTACTS_SQL = `SELECT c.value AS contact_id FROM json_each(?1) c JOIN account me ON me.id = ?2 LEFT JOIN player_contacts p ON p.contact_id = c.value
  WHERE EXISTS (SELECT 1 FROM player_account_contacts l WHERE l.contact_id = c.value AND l.account_id = ?2)
    OR (NOT EXISTS (SELECT 1 FROM player_account_contacts l WHERE l.contact_id = c.value) AND (
      (trim(coalesce(p.email, '')) <> '' AND lower(trim(p.email)) = lower(trim(me.email)))
      OR (p.contact_id IS NULL AND NOT EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.ghl_contact_id = c.value
        AND (s.player_account_id <> ?2 OR (s.player_account_id IS NULL AND lower(trim(s.player_email)) <> lower(trim(me.email))))))))`;
/** The ones of `contactIds` that are provably this account's own, by the rule above. Read by the privacy export and anonymise, and by the next window (issue #794). */
export async function ownContactIds(database: D1Database, accountId: string, contactIds: readonly string[]): Promise<Set<string>> {
  const { results } = await database.prepare(OWN_CONTACTS_SQL).bind(JSON.stringify(contactIds), accountId).all<{ contact_id: string }>();
  return new Set(results.map(row => row.contact_id));
}
