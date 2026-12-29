import { hasGhlCvLink } from "@/lib/migrated-fit";
import type { MigratedFitRow } from "@/lib/migrated-fit";
import { migratedContactSql } from "@/lib/player-stage";

/** Issue #876: the reads behind `migratedFit` and the CV link rule. Reads only. `c` is the SQL alias of a `player_contacts` row that is the player's own contact. */

/** The column as JSON, `{}` when it is empty or broken: `json_extract` fails the whole query on one bad row. */
const safe = (column: string) => `CASE WHEN json_valid(${column}) THEN ${column} ELSE '{}' END`;
/**
 * A part of the contact copy for `copyField` (lib/migrated-fit.ts), as one JSON column: the fields of GHL's list whose name or key has `word` in it, and the copy's values stored
 * under the key or the id of one of them (`toCopy` uses the id when GHL's list did not have the field). JavaScript picks the field and its value, as Player Detail does.
 */
const copyPartSql = (c: string, word: string) => {
  const fields = `(SELECT id, name, field_key FROM ghl_fields WHERE name LIKE '%${word}%' OR field_key LIKE '%${word}%' ORDER BY id)`;
  return `json_object('fields', json((SELECT json_group_array(json_object('id', f.id, 'field_key', f.field_key, 'name', f.name, 'data_type', '')) FROM ${fields} f)),
    'custom', json((SELECT json_group_object(e.key, CASE WHEN e.type IN ('array', 'object') THEN json(e.value) ELSE e.value END) FROM json_each(${safe(`${c}.contact_json`)}, '$.custom') e
      WHERE EXISTS (SELECT 1 FROM ${fields} f WHERE e.key = f.id OR e.key = f.field_key))))`;
};
const answer = (column: "submitted_answers" | "answers", path: string) => `json_extract(${safe(`x.${column}`)}, '$.${path}')`;
/** What `migratedFit` falls back to, as one JSON column: never the whole contact copy or the whole CV answers, and nothing a player typed in a draft but the date of birth. */
export const migratedFitSql = (c: string) => `json_object('dateOfBirth', json_extract(${safe(`${c}.contact_json`)}, '$.dateOfBirth'),
    'copy', json(${copyPartSql(c, "position")}),
    'submitted', json((SELECT json_object('position', ${answer("submitted_answers", "position")}, 'dateOfBirth', ${answer("submitted_answers", "personal.dob")}) FROM player_cv_answers x WHERE x.contact_id = ${c}.contact_id)),
    'draft', json((SELECT json_object('dateOfBirth', ${answer("answers", "personal.dob")}) FROM player_cv_answers x WHERE x.contact_id = ${c}.contact_id)))`;

/** A CV approved in the portal: with `hasGhlCvLink`, THE CV rule of a migrated player's Apply lock (`migratedCvApproved`). */
export const portalCvSql = (c: string) => `EXISTS (SELECT 1 FROM player_cvs v WHERE v.contact_id = ${c}.contact_id AND v.status = 'approved')`;
/** The contact's fields named like a CV, with their values, as one JSON column for `hasGhlCvLink`. Every label of `FIELD_LABELS.cvUrl` has "CV" in it; JavaScript picks the field. */
export const ghlCvFieldsSql = (c: string) => copyPartSql(c, "cv");
export const migratedCvApproved = (row: { portal_cv: number; ghl_cv_fields: string | null }) => row.portal_cv === 1 || hasGhlCvLink(row.ghl_cv_fields);

/** The row of a migrated player's own contact, by their login link (issue #722: the link proves whose contact it is); null for any other account. */
export const accountFitRow = (database: D1Database, accountId: string): Promise<MigratedFitRow | null> =>
  database.prepare(`SELECT c.list_json, ${migratedFitSql("c")} AS fit_json FROM player_account_contacts l JOIN player_contacts c ON c.contact_id = l.contact_id
    WHERE l.account_id = ? AND ${migratedContactSql("c")}`).bind(accountId).first<MigratedFitRow>();
/** The same by contact, for Player Detail: null when the contact is not a migrated player, or is Completed (they are matched to nothing). */
export const contactFitRow = (database: D1Database, contactId: string): Promise<MigratedFitRow | null> =>
  database.prepare(`SELECT c.list_json, ${migratedFitSql("c")} AS fit_json FROM player_contacts c WHERE c.contact_id = ? AND c.status <> 'completed' AND ${migratedContactSql("c")}`)
    .bind(contactId).first<MigratedFitRow>();
