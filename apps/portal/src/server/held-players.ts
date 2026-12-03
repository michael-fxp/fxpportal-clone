import { WAITING_FOR_FUNDS } from "@/lib/invoice";

export { WAITING_FOR_FUNDS };
/**
 * Board routing (plan 2, item 18; issue #366, R2 §6.4). Two facts about a contact's newest new-flow registration, for every staff read:
 * - Waiting for funds (`waitingForFundsSql`, `waitingForFunds`): the first funds are not confirmed yet (not Funds received). Staff see the work, but the CV Review "Approve" and the footage
 *   "Send to editor" are refused (and shown "Waiting for funds") until the funds are confirmed.
 * - Held (`notHeldSql`, `isHeld`): waiting for funds AND the CV and footage steps are not open to the player, that is no invoice details yet (they are sent after the proof, issue #176).
 *   A held player is left out of the boards and answers as missing. Issue #366: a player at Proof uploaded with invoice details is no longer held, so the CV Review queue, the Videos
 *   board and their files show the work as it comes in. A rejected proof (back to Awaiting payment) keeps the invoice details, so the saved work stays visible, still waiting for funds.
 * Old-flow records are never held or waiting. A contact links to its account through the submission, the stored login link or the CV row. `column` is the board's contact column.
 */
const WAITING = `held_s.flow_version = 2 AND held_s.status NOT IN ('funds_received', 'approved')
  AND NOT EXISTS (SELECT 1 FROM onboarding_submissions held_n WHERE held_n.id != held_s.id
    AND ((held_s.player_account_id IS NOT NULL AND held_n.player_account_id = held_s.player_account_id) OR (held_s.ghl_contact_id IS NOT NULL AND held_n.ghl_contact_id = held_s.ghl_contact_id))
    AND (held_n.submitted_at > held_s.submitted_at OR (held_n.submitted_at = held_s.submitted_at AND held_n.rowid > held_s.rowid)))`;
/* Review round 2, item 7: only the account's or contact's NEWEST registration counts (held_n: no newer one), so an old rejected or expired registration never hides a player whose newest one is in. */
/** Issue #366: the work is open to staff once the invoice details are in (only possible from Proof uploaded), except on a rejected registration. */
const HELD = `${WAITING} AND NOT (held_s.status != 'rejected' AND EXISTS (SELECT 1 FROM invoice_details held_d WHERE held_d.submission_id = held_s.id))`;
/**
 * NOT EXISTS, not NOT IN (review item 7): a NULL contact in a NOT IN list makes the test unknown for every row, which would hide the whole board. `column` must be qualified
 * (`v.ghl_contact_id`, `player_cvs.contact_id`), so it cannot bind to the subquery's own tables.
 */
const matches = (predicate: string, column: string) => `EXISTS (SELECT 1 FROM onboarding_submissions held_s WHERE ${predicate} AND (held_s.ghl_contact_id = ${column}
  OR EXISTS (SELECT 1 FROM player_account_contacts held_l WHERE held_l.account_id = held_s.player_account_id AND held_l.contact_id = ${column})
  OR EXISTS (SELECT 1 FROM player_cvs held_c WHERE held_c.player_account_id = held_s.player_account_id AND held_c.contact_id = ${column})))`;
export const notHeldSql = (column: string) => `NOT ${matches(HELD, column)}`;
/** Issue #366: true (SQL) while the contact's first funds are not confirmed. */
export const waitingForFundsSql = (column: string) => matches(WAITING, column);

/**
 * Review round 5, item 2: true while the contact is held. The boards leave held players out, and direct access (CV Review detail, its file, admin moves, a video's actions and files)
 * answers as if the record were missing, so a URL cannot reach a player before their work is open.
 */
export const isHeld = async (database: D1Database, contactId: string) =>
  Boolean(await database.prepare(`SELECT 1 AS held WHERE NOT ${notHeldSql("?1")}`).bind(contactId).first());
/** Issue #366: true while the contact's first funds are not confirmed: CV approval and the editor assignment are refused. */
export const waitingForFunds = async (database: D1Database, contactId: string) =>
  Boolean(await database.prepare(`SELECT 1 AS waiting WHERE ${waitingForFundsSql("?1")}`).bind(contactId).first());
