/**
 * Board routing (plan 2, item 18): the GHL contacts of new-flow players before Funds received. The CV Review and Videos boards leave these out, so nothing a player sent during the
 * check reaches the team before the money; at Funds received the same rows appear (nothing moves or is copied), and later items appear when sent. Old-flow records are never held.
 * A contact links to its account through the submission, the stored login link or the CV row. `column` is the board's contact column.
 */
const HELD = `held_s.flow_version = 2 AND held_s.status NOT IN ('funds_received', 'approved')
  AND NOT EXISTS (SELECT 1 FROM onboarding_submissions held_n WHERE held_n.id != held_s.id
    AND ((held_s.player_account_id IS NOT NULL AND held_n.player_account_id = held_s.player_account_id) OR (held_s.ghl_contact_id IS NOT NULL AND held_n.ghl_contact_id = held_s.ghl_contact_id))
    AND (held_n.submitted_at > held_s.submitted_at OR (held_n.submitted_at = held_s.submitted_at AND held_n.rowid > held_s.rowid)))`;
/* Review round 2, item 7: only the account's or contact's NEWEST registration holds (held_n: no newer one), so an old rejected or expired registration never hides a player whose newest one is in. */
/**
 * NOT EXISTS, not NOT IN (review item 7): a NULL contact in a NOT IN list makes the test unknown for every row, which would hide the whole board. `column` must be qualified
 * (`v.ghl_contact_id`, `player_cvs.contact_id`), so it cannot bind to the subquery's own tables.
 */
export const notHeldSql = (column: string) => `NOT EXISTS (SELECT 1 FROM onboarding_submissions held_s WHERE ${HELD} AND (held_s.ghl_contact_id = ${column}
  OR EXISTS (SELECT 1 FROM player_account_contacts held_l WHERE held_l.account_id = held_s.player_account_id AND held_l.contact_id = ${column})
  OR EXISTS (SELECT 1 FROM player_cvs held_c WHERE held_c.player_account_id = held_s.player_account_id AND held_c.contact_id = ${column})))`;

/**
 * Review round 5, item 2: true while the contact is held. The boards leave held players out, and direct access (CV Review detail, its file, admin moves, a video's actions and files)
 * answers as if the record were missing, so a URL cannot reach a player before Funds received.
 */
export const isHeld = async (database: D1Database, contactId: string) =>
  Boolean(await database.prepare(`SELECT 1 AS held WHERE NOT ${notHeldSql("?1")}`).bind(contactId).first());
