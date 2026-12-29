/**
 * Issue #722: a registration matched by guardian email or phone points at a contact that may be a sibling's, and the match keeps the contact's own email. So a contact on
 * this account's registrations is its own only when this account has its login link, or no account has the login link and either the contact's stored email is this
 * account's (the email check of `resolveOwnContact`), or no copy of it is stored and no other player registered on it (another account, or a registration with no account
 * yet under another player email). A stored copy with a blank email (a phone-only contact; a match writes no email) is not provably the account's. Not `accountForContact`'s newest-registration fallback: the newest registration on a contact can be the guardian match itself.
 * True for an own contact. `contact` and `account` are SQL expressions; they must not use the aliases me, op, ol, os.
 */
export const ownContactSql = (contact: string, account: string) => `EXISTS (SELECT 1 FROM account me LEFT JOIN player_contacts op ON op.contact_id = ${contact}
  WHERE me.id = ${account} AND (EXISTS (SELECT 1 FROM player_account_contacts ol WHERE ol.contact_id = ${contact} AND ol.account_id = me.id)
    OR (NOT EXISTS (SELECT 1 FROM player_account_contacts ol WHERE ol.contact_id = ${contact}) AND (
      (trim(coalesce(op.email, '')) <> '' AND lower(trim(op.email)) = lower(trim(me.email)))
      OR (op.contact_id IS NULL AND NOT EXISTS (SELECT 1 FROM onboarding_submissions os WHERE os.ghl_contact_id = ${contact}
        AND (os.player_account_id <> me.id OR (os.player_account_id IS NULL AND lower(trim(os.player_email)) <> lower(trim(me.email))))))))))`;
/** The ones of `contactIds` that are provably this account's own, by the rule above. Read by the privacy export and anonymise, and by the next window (issue #794). */
export async function ownContactIds(database: D1Database, accountId: string, contactIds: readonly string[]): Promise<Set<string>> {
  const { results } = await database.prepare(`SELECT c.value AS contact_id FROM json_each(?1) c WHERE ${ownContactSql("c.value", "?2")}`).bind(JSON.stringify(contactIds), accountId).all<{ contact_id: string }>();
  return new Set(results.map(row => row.contact_id));
}
