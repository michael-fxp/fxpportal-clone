import { buildCvPrefill, contactIntakeCv } from "@/lib/cv-prefill";
import type { CvPrefill, CvPrefillRecord, IntakeCvFile } from "@/lib/cv-prefill";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { invalidSlots, missingSources, prefillLogLines } from "@/lib/prefill-sources";
import { hasFormerOwner, withoutFormerAnswers } from "./cv-removed";
import type { OwnAccount, OwnContact } from "./own-contact";
import { planProfile } from "./unpaid-home";

/**
 * Issue #334 (PR B): the CV form's prefill on the server. One builder for GET /api/player/cv/answers, Create CV with us (`chooseCvForm`) and the player details page, so the
 * three never differ. Reads the player's latest active onboarding record from D1 and the contact `resolveOwnContact` already gave: no extra GHL call, no PDF fetch.
 */

/**
 * The player's latest active onboarding record: approved, or a new-flow one not rejected, not purged and not replaced by a resubmission. A LEFT JOIN, so a Flow 1 player
 * without a plan still gives the registration answers. Only this account's records whose player email is the account's.
 */
const RECORD_SQL = `SELECT s.answers_json, p.profile_json
  FROM onboarding_submissions s
  LEFT JOIN payment_plans p ON p.submission_id = s.id
  WHERE s.player_account_id = ?
    AND lower(trim(s.player_email)) = ?
    AND (s.status = 'approved' OR (s.flow_version = 2 AND s.status != 'rejected'))
    AND s.purged_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)
  ORDER BY s.submitted_at DESC, s.rowid DESC
  LIMIT 1`;

/** The record's parts the CV reads, or null (no record, or a read that failed: the GHL contact still prefills). */
export async function onboardingRecordOf(database: D1Database, account: OwnAccount): Promise<CvPrefillRecord | null> {
  try {
    const row = await database.prepare(RECORD_SQL).bind(account.id, account.email.trim().toLowerCase()).first<{ answers_json: string | null; profile_json: string | null }>();
    if (!row) return null;
    let answers: Partial<OnboardingAnswers> | null = null;
    try { const parsed = JSON.parse(row.answers_json ?? "null") as unknown; answers = parsed && typeof parsed === "object" ? parsed as Partial<OnboardingAnswers> : null; } catch { answers = null; }
    return { answers, profile: row.profile_json ? planProfile(row.profile_json) : null };
  } catch {
    console.error(JSON.stringify({ event: "cv_prefill_record_failed" }));
    return null;
  }
}

/** A short, non-personal key of one contact's file link: the first 16 hex characters of SHA-256 of `<contact>:<link>`. Names the browser's once-per-session mark and the R2 copy. */
export async function intakeKeyOf(contactId: string, url: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${contactId}:${url}`)));
  return [...digest.slice(0, 8)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

type ReadyContact = Extract<OwnContact, { status: "ready" }>;
export type CvPrefillResult = CvPrefill & { intakeCv: (IntakeCvFile & { key: string }) | null };

/**
 * The prefilled answers, the GHL values that did not map, and the pre-call CV PDF on the contact (with its key), for this player.
 * Issue #727: on a contact whose former owner was anonymised, GHL can still hold that person's details, so only this player's own registration fills the form.
 */
export async function cvPrefillFor(database: D1Database, own: ReadyContact, account: OwnAccount): Promise<CvPrefillResult> {
  const [record, former] = await Promise.all([onboardingRecordOf(database, account), hasFormerOwner(database, own.contactId)]);
  const contact = former ? withoutFormerAnswers(own.contact) : own.contact;
  const prefill = buildCvPrefill({ record, contact, fields: own.fields });
  // Issue #455: event names and slot names only, never a value.
  for (const line of prefillLogLines("cv", missingSources(own.fields, "cv"), invalidSlots(prefill.unmapped))) console.log(line);
  const file = contactIntakeCv(contact, own.fields);
  return { ...prefill, intakeCv: file ? { ...file, key: await intakeKeyOf(own.contactId, file.url) } : null };
}
