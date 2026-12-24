import { ANONYMISED_NAME } from "@/lib/privacy";
import { fieldsFor } from "@/lib/prefill-sources";
import { matchFieldDefs } from "@/lib/players";
import type { GhlContact, GhlField } from "@/lib/players";

/*
 * Issue #727: a CV after "Anonymise player" (`anonymisePlayer`). The anonymise keeps the CV row and its status, the account's links and the GHL contact, so two rules hold here, both as SQL so they
 * are checked inside the write and not only before it:
 *   1. A removed CV is closed. No write of its player or of staff lands on it, however long ago it was started or authorised.
 *   2. A player who registers again on the same GHL contact starts clean (`startCleanStatements`): a new CV, with nothing of the former player's, not the removed row under a new name.
 */

/** SQL: this `player_cvs` row (its table name or alias) was removed. A missing file alone does not say so: a CV sent from the portal form has none either. */
export const removedCvSql = (cv: string) => `(${cv}.player_name = '${ANONYMISED_NAME}' AND ${cv}.file_key IS NULL)`;
export const isRemovedCv = (row: { player_name: string; file_key: string | null }) => row.player_name === ANONYMISED_NAME && !row.file_key;

/** SQL: the account (an expression or a placeholder) was not anonymised. */
export const accountKeptSql = (account: string) => `NOT EXISTS (SELECT 1 FROM deletion_requests dr WHERE dr.status = 'anonymised' AND dr.account_id = ${account})`;
export const accountKept = async (database: D1Database, accountId: string) => !!(await database.prepare(`SELECT ${accountKeptSql("?")} AS kept`).bind(accountId).first<{ kept: number }>())?.kept;

/** SQL: the account was anonymised as this contact's owner. A contact its anonymise left as is (`keptContacts`, issue #722) was never its own. */
export const anonymisedOwnerSql = (account: string, contact: string) => `EXISTS (SELECT 1 FROM deletion_requests dr WHERE dr.status = 'anonymised' AND dr.account_id = ${account}
  AND NOT EXISTS (SELECT 1 FROM deletion_request_events de, json_each(de.detail_json, '$.keptContacts') kept WHERE de.request_id = dr.id AND de.kind = 'anonymised' AND kept.value = ${contact}))`;

/** True when a former owner of this contact was anonymised, so its GHL values can still be theirs (Anonymise does not change GHL). */
export const hasFormerOwner = async (database: D1Database, contactId: string) => !!(await database.prepare(`SELECT EXISTS (
    SELECT 1 FROM (SELECT account_id AS id FROM player_account_contacts WHERE contact_id = ?1 UNION SELECT player_account_id FROM onboarding_submissions WHERE ghl_contact_id = ?1 AND player_account_id IS NOT NULL) owner
    WHERE ${anonymisedOwnerSql("owner.id", "?1")}) AS former`).bind(contactId).first<{ former: number }>())?.former;

/** The statements that clear a removed CV for the account starting a new one, for the front of that batch: nothing when the CV is not a removed one or the account itself was anonymised. */
export function startCleanStatements(database: D1Database, contactId: string, accountId: string): D1PreparedStatement[] {
  const removed = `contact_id = ?1 AND EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = ?1 AND ${removedCvSql("c")}) AND ${accountKeptSql("?2")}`;
  // The CV row goes last: the others are cleared only while it is there. Its events stay (dates only), so the public link's version never repeats.
  return ["player_cv_answers", "player_cv_update_requests", "player_cvs"].map(table => database.prepare(`DELETE FROM ${table} WHERE ${removed}`).bind(contactId, accountId));
}

/** What the CV form may read from a contact with a former owner: who the player is, and no answer of the contact's. Their own registration still fills the form. */
export const withoutFormerAnswers = ({ id, firstName, lastName, contactName, email }: GhlContact): GhlContact => ({ id, firstName, lastName, contactName, email });

/** The contact without its CV links (the CV Link and the pre-call CV PDF), for a page that must not show a former CV. */
export function withoutCvLinks(contact: GhlContact, fields: readonly GhlField[]): GhlContact {
  const links = new Set([...matchFieldDefs(fields).cvUrl, ...fieldsFor(fields, ["intakeCv"] as const).intakeCv].map(field => field.id));
  return { ...contact, ...(contact.customFields ? { customFields: contact.customFields.filter(entry => !entry.id || !links.has(entry.id)) } : {}) };
}

/** Removes a file whose upload was authorised before its player was anonymised and stored after it. True when it was removed. */
export async function dropLateUpload(database: D1Database, files: Partial<Pick<R2Bucket, "delete">>, accountId: string, key: string): Promise<boolean> {
  if (await accountKept(database, accountId)) return false;
  try { await files.delete?.(key); } catch { console.error(JSON.stringify({ event: "cv_late_upload_cleanup_failed" })); }
  return true;
}
