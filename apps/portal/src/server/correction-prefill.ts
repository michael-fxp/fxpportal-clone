import { correctionParentFill } from "@/lib/lead-prefill";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { fieldsFor, invalidSlots, missingSources, prefillLogLines } from "@/lib/prefill-sources";
import { parentPrefill } from "@/lib/registration";
import { getLeadContact } from "./ghl";
import type { GhlConfig } from "./ghl";

/**
 * Issue #455 PR 2 (decision 13): the legacy correction form's parent prefill. One GHL read of the registration's contact (read only; nothing is written), then Parent Name and
 * Parent Email Address fill where the sent-back answers are empty (`correctionParentFill`). Any failure leaves the answers as they are. Logs carry event and slot names only.
 */
export async function correctionPrefill(answers: OnboardingAnswers, contactId: string | null | undefined, ghl: () => Promise<GhlConfig>): Promise<{ answers: OnboardingAnswers; filled: string[] }> {
  if (!contactId || answers.respondentRole !== "guardian" || (answers.parentName.trim() && answers.guardianEmail.trim())) return { answers, filled: [] };
  try {
    const found = await getLeadContact(await ghl(), contactId);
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
