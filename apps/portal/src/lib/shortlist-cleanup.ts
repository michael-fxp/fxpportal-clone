/**
 * Issue #702: the Shortlist form rows of the PWTest registrations, for `scripts/e2e-cleanup.ts`. `list` is the quoted, checked registration IDs ("'id1','id2'"). The rows are found
 * by the registrations' contacts and accounts; the events go first. Plain SQL text: the script runs each through `wrangler d1 execute`.
 */
export function shortlistCleanupSql(list: string): string[] {
  const contacts = `SELECT ghl_contact_id FROM onboarding_submissions WHERE id IN (${list}) AND ghl_contact_id IS NOT NULL`;
  const accounts = `SELECT player_account_id FROM onboarding_submissions WHERE id IN (${list}) AND player_account_id IS NOT NULL`;
  const forms = `SELECT contact_id FROM shortlist_forms WHERE contact_id IN (${contacts}) OR account_id IN (${accounts})`;
  return [`DELETE FROM shortlist_form_events WHERE contact_id IN (${contacts}) OR contact_id IN (${forms})`, `DELETE FROM shortlist_drafts WHERE contact_id IN (${contacts}) OR account_id IN (${accounts})`,
    `DELETE FROM shortlist_forms WHERE contact_id IN (${contacts}) OR account_id IN (${accounts})`];
}
