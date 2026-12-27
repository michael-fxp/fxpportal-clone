import { WAITING_FOR_FUNDS } from "@/lib/invoice";

export { WAITING_FOR_FUNDS };
/**
 * Board routing (plan 2, item 18; issue #366, R2 §6.4). Two facts about a contact's newest new-flow registration, for every staff read:
 * - Waiting for funds (`waitingForFundsSql`, `waitingForFunds`): the first funds are not confirmed yet (not Funds received). Staff see the CV, marked "Waiting for funds", and its approval
 *   is refused. Issue #819: they see no footage at all (`footageOpenSql`): no list, page, count, alert, file or archive has it, and direct access answers as if it were missing.
 * - Held (`notHeldSql`, `isHeld`): waiting for funds AND the CV and footage steps are not open to the player, that is no invoice details yet (they are sent after the proof, issue #176).
 *   A held player's CV is left out of CV Review and answers as missing. Issue #366: a player at Proof uploaded with invoice details is no longer held, so CV Review shows the CV as it
 *   comes in. A rejected proof (back to Awaiting payment) keeps the invoice details, so the saved CV stays visible, still waiting for funds.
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
/** The contacts `waitingForFundsSql` is true for, as one list, so a query over many rows works it out once. */
const WAITING_CONTACTS = `SELECT held_s.ghl_contact_id FROM onboarding_submissions held_s WHERE ${WAITING} AND held_s.ghl_contact_id IS NOT NULL
  UNION SELECT held_l.contact_id FROM onboarding_submissions held_s JOIN player_account_contacts held_l ON held_l.account_id = held_s.player_account_id WHERE ${WAITING}
  UNION SELECT held_c.contact_id FROM onboarding_submissions held_s JOIN player_cvs held_c ON held_c.player_account_id = held_s.player_account_id WHERE ${WAITING}`;
/** Issue #819: true (SQL) when the contact's first funds are confirmed, or it never waits for any (an old-flow player). For footage with no video row: extra clips and withdrawn footage. */
export const footageOpenSql = (column: string) => `${column} NOT IN (${WAITING_CONTACTS})`;
/**
 * Issue #819: true (SQL) when the team may see a video. `video` is `player_videos` or its alias. Every staff read of a video has it. A video with an editor, or done, came in under an
 * earlier registration whose funds were confirmed, so a newer registration that waits for funds leaves it open.
 */
export const videoOpenSql = (video: string) => `(${video}.assigned_editor_id IS NOT NULL OR ${video}.status = 'done' OR ${footageOpenSql(`${video}.ghl_contact_id`)})`;
/**
 * Issue #819: true (SQL) when the contact waits for funds and the form was sent for footage the team may not see yet (or withdrawn since): the Shortlist form's links and its notice
 * wait too. `contact` must be qualified, or a bound parameter.
 */
export const formLinksHeldSql = (contact: string) => `(NOT ${footageOpenSql(contact)} AND (NOT EXISTS (SELECT 1 FROM player_videos held_v WHERE held_v.ghl_contact_id = ${contact})
  OR EXISTS (SELECT 1 FROM player_videos held_v WHERE held_v.ghl_contact_id = ${contact} AND held_v.assigned_editor_id IS NULL AND held_v.status <> 'done')))`;
/**
 * Issue #819: true (SQL) for a `plan_events` row (alias `event`) the team may see. The player's "footage received" email, sent or not, is logged on every registration with their address
 * as player or payer, and would tell the team about footage that is still hidden, so it is left out while the player waits for funds.
 */
export const footageMailOpenSql = (event: string) => `(CASE WHEN json_valid(${event}.detail_json) THEN json_extract(${event}.detail_json, '$.template') END IS NOT 'footage_received'
  OR NOT EXISTS (SELECT 1 FROM onboarding_submissions held_e JOIN onboarding_submissions held_s ON held_s.id = held_e.id OR held_s.player_account_id = held_e.player_account_id
    OR held_s.ghl_contact_id = held_e.ghl_contact_id
    OR lower(held_s.player_email) IN (lower(held_e.player_email), (SELECT lower(held_p.payer_email) FROM payment_plans held_p WHERE held_p.submission_id = held_e.id)) WHERE held_e.id = ${event}.submission_id AND ${WAITING}))`;

/**
 * Review round 5, item 2: true while the contact is held. CV Review leaves held players out, and direct access (its detail page, its file, admin moves) answers as if the record
 * were missing, so a URL cannot reach a player before their work is open.
 */
export const isHeld = async (database: D1Database, contactId: string) =>
  Boolean(await database.prepare(`SELECT 1 AS held WHERE NOT ${notHeldSql("?1")}`).bind(contactId).first());
/** Issue #366: true while the contact's first funds are not confirmed: CV approval is refused and the footage is hidden from the team. */
export const waitingForFunds = async (database: D1Database, contactId: string) =>
  Boolean(await database.prepare(`SELECT 1 AS waiting WHERE ${waitingForFundsSql("?1")}`).bind(contactId).first());
