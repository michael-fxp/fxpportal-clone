import { correctionParentFill } from "@/lib/lead-prefill";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { fieldsFor, invalidSlots, missingSources, prefillLogLines } from "@/lib/prefill-sources";
import { parentPrefill } from "@/lib/registration";
import { getLeadContact } from "./ghl";
import type { GhlConfig } from "./ghl";
import { playerCopyFirst } from "./ghl-copy";
import type { Defer } from "./ghl-copy";

/**
 * Issue #455 PR 2 (decision 13): the legacy correction form's parent prefill. One GHL read of the registration's contact (read only; nothing is written), then Parent Name and
 * Parent Email Address fill where the sent-back answers are empty (`correctionParentFill`). Any failure leaves the answers as they are. Logs carry event and slot names only.
 */
/**
 * Issue #539 (PRD #535, decision 6): with `copy`, the contact comes copy first (`playerCopyFirst`: the D1 copy, one older than 15 minutes refreshed from GHL after the
 * response through `defer`); only a contact with no D1 copy (a lead usually has none) is read from GHL live. The onboarding page calls this only inside the correction
 * form's own Suspense (`CorrectionFormSection`), never before the shell.
 */
export async function correctionPrefill(answers: OnboardingAnswers, contactId: string | null | undefined, ghl: () => Promise<GhlConfig>, copy?: { database: D1Database; defer: Defer }): Promise<{ answers: OnboardingAnswers; filled: string[] }> {
  if (!contactId || answers.respondentRole !== "guardian" || (answers.parentName.trim() && answers.guardianEmail.trim())) return { answers, filled: [] };
  try {
    const config = await ghl(), stored = copy ? await playerCopyFirst(config, copy.database, contactId, copy.defer) : undefined;
    const found = stored?.status === "copy" ? { contact: stored.value.contact, fields: stored.value.fields } : await getLeadContact(config, contactId);
    if (!found) return { answers, filled: [] };
    const parent = parentPrefill(found.contact, fieldsFor(found.fields, ["parentName", "parentEmail"]));
    for (const line of prefillLogLines("legacy", missingSources(found.fields, "legacy"), invalidSlots({ parentEmail: parent.invalid.email }))) console.log(line);
    const patch = correctionParentFill(answers, parent.values);
    return { answers: { ...answers, ...patch }, filled: Object.keys(patch) };
  } catch {
    console.error(JSON.stringify({ event: "correction_prefill_failed" }));
    return { answers, filled: [] };
  }
}
