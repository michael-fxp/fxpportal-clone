/**
 * Board routing (plan 2, item 18): the GHL contacts of new-flow players before Funds received. The CV Review and Videos boards leave these out, so nothing a player sent during the
 * check reaches the team before the money; at Funds received the same rows appear (nothing moves or is copied), and later items appear when sent. Old-flow records are never held.
 * A contact links to its account through the submission, the stored login link or the CV row. `column` is the board's contact column.
 */
const HELD = "s.flow_version = 2 AND s.status NOT IN ('funds_received', 'approved')";
export const notHeldSql = (column: string) => `${column} NOT IN (
  SELECT s.ghl_contact_id FROM onboarding_submissions s WHERE s.ghl_contact_id IS NOT NULL AND ${HELD}
  UNION SELECT l.contact_id FROM player_account_contacts l JOIN onboarding_submissions s ON s.player_account_id = l.account_id WHERE ${HELD}
  UNION SELECT c.contact_id FROM player_cvs c JOIN onboarding_submissions s ON s.player_account_id = c.player_account_id WHERE ${HELD})`;
