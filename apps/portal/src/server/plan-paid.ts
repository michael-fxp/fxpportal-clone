/**
 * Issue #598 (R3.1 spec 4.7, owner decision D2 reversing the 25 Nov decision of #264): a new-flow split or Custom plan whose first funds are in but whose last payment is not
 * recorded is not fully paid. Club outreach, opportunity requests and the "presenting you to clubs" lines of emails 20, 22 and the onboard reminder wait for it.
 * Kept light (SQL only, no payment flow import): the request lock, the CV and video mails and the onboarding job all read it.
 *
 * Not fully paid = Funds received, a split (a Custom plan is a split with a schedule) with a payment still to come, and the
 * recorded total of the instalment now payable below what is due (the allowance of an accepted short payment counts). The amount decides, not the fully paid stamp (`club_outreach_started_at`): voiding the last payment never clears the stamp. A full payment, a card payment and "I paid in full"
 * plans are never in it; neither are old-flow or migrated players (no new-flow plan).
 */
const NOT_FULLY_PAID = `s.flow_version = 2 AND s.status = 'funds_received' AND p.payment_option = 'split' AND p.paid_in_full_card = 0 AND p.paid_in_full_at IS NULL AND p.split_second_minor > 0
  AND (SELECT COALESCE(SUM(pp.amount_minor), 0) FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.seq = p.next_seq AND pp.rejected_at IS NULL AND pp.recorded_at IS NOT NULL)
    < COALESCE(p.next_due_minor, p.split_second_minor) - COALESCE(p.next_due_allowance_minor, 0)`;
const FROM = "FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id";
const NEWEST = (column: string, value = "?") => `s.id = (SELECT n.id FROM onboarding_submissions n WHERE n.${column} = ${value} AND n.flow_version = 2 ORDER BY n.submitted_at DESC, n.rowid DESC LIMIT 1)`;

/** True while this registration's plan is not fully paid (see above). */
export const submissionNotFullyPaid = async (database: D1Database, submissionId: string): Promise<boolean> =>
  Boolean(await database.prepare(`SELECT 1 ${FROM} WHERE s.id = ? AND ${NOT_FULLY_PAID}`).bind(submissionId).first());

/** The same for the account's newest new-flow registration, as SQL (`account` is an SQL expression for the account ID). False for an account with none. */
export const accountNotFullyPaidSql = (account: string) => `EXISTS (SELECT 1 ${FROM} WHERE ${NEWEST("player_account_id", account)} AND ${NOT_FULLY_PAID})`;
export const accountNotFullyPaid = async (database: D1Database, accountId: string): Promise<boolean> =>
  (await database.prepare(`SELECT ${accountNotFullyPaidSql("?1")} AS owing`).bind(accountId).first<{ owing: number }>())?.owing === 1;

/** The same for the contact's newest new-flow registration (the CV and video emails know the GHL contact, not the account). */
export const contactNotFullyPaid = async (database: D1Database, contactId: string): Promise<boolean> =>
  Boolean(await database.prepare(`SELECT 1 ${FROM} WHERE s.id = (SELECT n.id FROM onboarding_submissions n WHERE n.flow_version = 2
    AND (n.ghl_contact_id = ?1 OR n.player_account_id IN (SELECT l.account_id FROM player_account_contacts l WHERE l.contact_id = ?1)) ORDER BY n.submitted_at DESC, n.rowid DESC LIMIT 1) AND ${NOT_FULLY_PAID}`).bind(contactId).first());
