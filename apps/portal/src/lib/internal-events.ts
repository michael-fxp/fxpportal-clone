/**
 * Issue #155: `plan_events` kinds that are internal records, never shown or exported: not in the review payload, the evidence export or the activity log.
 * - `letter_invite`: the invitation the player letter carried (the setup WhatsApp may send only it, or a renewal setup made).
 * - `setup_renewal`: a renewal the setup WhatsApp made for an expired link (its ID and the ID it replaced).
 */
export const INTERNAL_EVENT_KINDS = ["letter_invite", "setup_renewal"] as const;
/** The kinds as an SQL list, for `kind IN` / `kind NOT IN`. */
export const INTERNAL_EVENTS_SQL = `(${INTERNAL_EVENT_KINDS.map(kind => `'${kind}'`).join(", ")})`;
