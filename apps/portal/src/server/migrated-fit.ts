import type { MigratedFitRow } from "@/lib/migrated-fit";
import { migratedContactSql } from "@/lib/player-stage";

/** Issue #876: the reads behind `migratedFit` and the CV link rule. Reads only. `c` is the SQL alias of a `player_contacts` row that is the player's own contact. */

/** The column as JSON, `{}` when it is empty or broken: `json_extract` fails the whole query on one bad row. */
const safe = (column: string) => `CASE WHEN json_valid(${column}) THEN ${column} ELSE '{}' END`;
const custom = (c: string, key: string) => `json_extract(${safe(`${c}.contact_json`)}, '$.custom."contact.${key}"')`;
const answers = (c: string, column: "submitted_answers" | "answers") =>
  `json((SELECT json_object('position', json_extract(${safe(`x.${column}`)}, '$.position'), 'dateOfBirth', json_extract(${safe(`x.${column}`)}, '$.personal.dob')) FROM player_cv_answers x WHERE x.contact_id = ${c}.contact_id))`;

/** What `migratedFit` falls back to, as one JSON column: never the whole contact copy or the whole CV answers. */
export const migratedFitSql = (c: string) => `json_object('dateOfBirth', json_extract(${safe(`${c}.contact_json`)}, '$.dateOfBirth'),
    'primary', ${custom(c, "primary_position")}, 'secondary', ${custom(c, "secondary_position")}, 'listed', ${custom(c, "positions")}, 'submitted', ${answers(c, "submitted_answers")}, 'draft', ${answers(c, "answers")})`;

/**
 * Owner decision, 29 Dec 2026: a CV link on a migrated player's own GHL contact counts as an approved CV when it was typed with `https://`. The link is read, never opened.
 * `list_json.cvUrl` is the link the portal shows; a bare domain is stored there with `https://` added, so the value as typed in the copy decides when the copy has it.
 */
export const ghlCvLinkSql = (c: string) => {
  const url = `json_extract(${safe(`${c}.list_json`)}, '$.cvUrl')`;
  return `COALESCE(${url} LIKE 'https://_%' AND COALESCE((SELECT max(instr(e.value, ${url}) > 0) FROM json_each(${safe(`${c}.contact_json`)}, '$.custom') e WHERE instr(e.value, substr(${url}, 9)) > 0), 1), 0)`;
};
/** THE CV rule of a migrated player's Apply lock: a CV approved in the portal, or the link above. */
export const migratedCvSql = (c: string) => `(EXISTS (SELECT 1 FROM player_cvs v WHERE v.contact_id = ${c}.contact_id AND v.status = 'approved') OR ${ghlCvLinkSql(c)})`;

/** The row of a migrated player's own contact, by their login link (issue #722: the link proves whose contact it is); null for any other account. */
export const accountFitRow = (database: D1Database, accountId: string): Promise<MigratedFitRow | null> =>
  database.prepare(`SELECT c.list_json, ${migratedFitSql("c")} AS fit_json FROM player_account_contacts l JOIN player_contacts c ON c.contact_id = l.contact_id
    WHERE l.account_id = ? AND ${migratedContactSql("c")}`).bind(accountId).first<MigratedFitRow>();
/** The same by contact, for Player Detail: null when the contact is not a migrated player, or is Completed (they are matched to nothing). */
export const contactFitRow = (database: D1Database, contactId: string): Promise<MigratedFitRow | null> =>
  database.prepare(`SELECT c.list_json, ${migratedFitSql("c")} AS fit_json FROM player_contacts c WHERE c.contact_id = ? AND c.status <> 'completed' AND ${migratedContactSql("c")}`)
    .bind(contactId).first<MigratedFitRow>();
