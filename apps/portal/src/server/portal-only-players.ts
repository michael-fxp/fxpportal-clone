/**
 * Approved players GHL never had (staging): with GHL read-only, an approval stores a `skipped-<uuid>` contact ID instead of creating a contact, so no import
 * or sync ever adds the player to `player_contacts` and the Players list would never show them. The approval adds the row itself, in its own batch.
 *
 * - Only `skipped-` IDs, which only read-only GHL hands out, so production is unchanged.
 * - Status `onboarding`: what the GHL rule gives a contact the approval tags `pro_pathway` with no Program Status (`playerList`).
 * - `added_by` = `portal-approval`. The sync and imports only add contacts GHL returns and only refresh rows GHL returns, and nothing deletes
 *   `player_contacts` rows, so a `skipped-` row is never overwritten or removed.
 * - ON CONFLICT DO NOTHING: running it again (a retried approval, the backfill in migration 0028) changes nothing, so a status set since stays.
 * Migration 0028 runs the same statement over every approved submission; keep the two in step.
 */
export const PORTAL_ONLY_SOURCE = "portal-approval";

const answer = (key: string) => `trim(coalesce(json_extract(s.answers_json, '$.${key}'), ''))`;
export const PORTAL_ONLY_INSERT = `INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at)
  SELECT s.ghl_contact_id, ${answer("firstName")}, ${answer("lastName")}, s.player_email, 'onboarding',
    json_object('name', trim(${answer("firstName")} || ' ' || ${answer("lastName")}), 'window', 'Single', 'passportRegion', '', 'passportCountry', json('[]'), 'positions', json('[]'),
      'partners', json('[]'), 'cvUrl', '', 'videoUrl', '', 'tmUrl', '', 'preferredCountries', json('[]'), 'club', '',
      'paymentPlan', CASE WHEN ${answer("paymentPlan")} IN ('full', 'split', 'custom') THEN ${answer("paymentPlan")} ELSE '' END, 'dateOfBirth', NULL),
    '${PORTAL_ONLY_SOURCE}', coalesce(s.decided_at, s.updated_at, s.submitted_at), coalesce(s.decided_at, s.updated_at, s.submitted_at)
  FROM onboarding_submissions s WHERE s.status = 'approved' AND s.ghl_contact_id LIKE 'skipped-%'`;

/** The statement for one submission, for the approval batch: adds nothing unless that submission is now approved with a `skipped-` ID. */
export const addPortalOnlyPlayer = (database: D1Database, submissionId: string) =>
  database.prepare(`${PORTAL_ONLY_INSERT} AND s.id = ? ON CONFLICT (contact_id) DO NOTHING`).bind(submissionId);
