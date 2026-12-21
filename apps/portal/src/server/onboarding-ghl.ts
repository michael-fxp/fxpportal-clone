import { emailOk, whatsappNumber, withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { matchLabels } from "@/lib/players";
import type { GhlField } from "@/lib/players";

/**
 * GHL mapping of an approved submission (plans 0025 and 0027). Only player approval writes to GHL (see player-approvals.ts); this file is pure, so it is tested
 * without network. Approval writes First Name, Last Name, Phone (WhatsApp), the Parent Email custom field for a guardian, and adds the `pro_pathway` tag
 * so the player lands in the Onboarding tab of Players. Nothing else is sent: the other answers stay in D1.
 */
export const APPROVAL_TAG = "pro_pathway";
/** Issue #696: added with `APPROVAL_TAG` when an admin assigns a player's video highlights to an editor (src/server/video-ghl-payload.ts). */
export const CV_COMPLETE_TAG = "cv_complete";

/**
 * GHL custom-field labels, matched like the Players columns (see matchLabels). The only custom field approval writes is the parent's email, for a guardian.
 * Matching is by label, so a location with none of these labels simply gets no Parent Email (plan 0027, "To confirm").
 */
export const ONBOARDING_FIELD_LABELS = {
  guardianEmail: ["Parent Email", "Guardian Email", "Guardian's Email"],
} as const;

/** The location's Parent Email custom field, best label match first, or undefined when the location has none. */
export const parentEmailField = (fields: readonly GhlField[]): GhlField | undefined => matchLabels(fields, ONBOARDING_FIELD_LABELS).guardianEmail[0];

/** How the approval found the contact it writes to. `guardian` and `phone` mean the record may be the guardian's own or a sibling's. */
export type ContactMatch = "player" | "guardian" | "phone" | "none";

export type BuiltContact = {
  contact: { firstName?: string; lastName?: string; email?: string; phone?: string; customFields?: { id: string; field_value: string }[] };
};

/**
 * Contact body for the create or update. Empty values are never sent, so an existing contact keeps what it has. A contact found only through the guardian
 * email or the phone number gets no name or email (the record may not be the player's), but still gets the phone, the parent email and the tag. Parent Email goes out only when
 * the respondent is the guardian, the address is valid and the location has a field for it. Parent Name is never sent to GHL. A GHL refusal of the custom
 * field is retried by the caller without fields (`withFields: false`).
 */
export function buildContact(stored: Partial<OnboardingAnswers>, fields: readonly GhlField[], extra: { withFields?: boolean; matchedBy?: ContactMatch } = {}): BuiltContact {
  const answers = withDefaults(stored);
  const parentEmail = answers.respondentRole === "guardian" ? answers.guardianEmail.trim() : "";
  const field = extra.withFields === false ? undefined : parentEmailField(fields);
  const customFields = field && parentEmail && emailOk(parentEmail) ? [{ id: field.id, field_value: parentEmail }] : [];
  const phone = whatsappNumber(answers);
  const identity = extra.matchedBy === "guardian" || extra.matchedBy === "phone" ? {} : { firstName: answers.firstName, lastName: answers.lastName, email: answers.playerEmail };
  return {
    contact: { ...identity, ...(phone ? { phone } : {}), ...(customFields.length ? { customFields } : {}) },
  };
}
