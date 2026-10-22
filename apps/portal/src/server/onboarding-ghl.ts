import { RESPONDENT_ROLES, formatBytes, paymentChannelLabel, receiptType, whatsappNumber } from "@/lib/onboarding";
import type { OnboardingAnswers, ReceiptKind } from "@/lib/onboarding";
import { matchLabels } from "@/lib/players";
import type { GhlField } from "@/lib/players";

/**
 * GHL mapping of an approved submission. Only player approval writes to GHL (see player-approvals.ts); this file is pure, so it is tested without network.
 * Approval adds the `pro_pathway` tag so the player lands in the Onboarding tab of Player Portal Management.
 */
export const APPROVAL_TAG = "pro_pathway";
export const ONBOARDING_SOURCE = "Portal onboarding form";

/** GHL custom-field labels per answer, best match first (matched like the Players columns, see matchLabels). Missing fields are skipped. */
export const ONBOARDING_FIELD_LABELS = {
  program: ["Program", "Program Type", "Package"],
  paymentChannel: ["Payment Channel", "Payment Method", "Payment Provider"],
  respondentRole: ["Form Completed By", "Respondent Role"],
  guardianEmail: ["Guardian Email", "Guardian's Email", "Parent Email"],
} as const;
type FieldName = keyof typeof ONBOARDING_FIELD_LABELS;

const roleLabel = (value: string) => RESPONDENT_ROLES.find(item => item.value === value)?.label ?? value;

/** What each mapped answer holds, and how it is named in the note when no GHL field exists for it. */
function answerValues(a: OnboardingAnswers): { name: FieldName; title: string; value: string }[] {
  return [
    { name: "program", title: "Program", value: a.program },
    { name: "paymentChannel", title: "Payment method", value: paymentChannelLabel(a.paymentChannel) },
    { name: "respondentRole", title: "Form completed by", value: roleLabel(a.respondentRole) },
    { name: "guardianEmail", title: "Guardian email", value: a.guardianEmail },
  ];
}

export type BuiltContact = {
  contact: { firstName: string; lastName: string; email: string; phone?: string; source: string; customFields: { id: string; field_value: string }[] };
  note: string;
  /** Titles of the answers that matched no GHL field. */
  unmapped: string[];
};

/**
 * Contact body for the upsert and the note text. Answers with a matching custom field (by label) become field values; the rest go
 * into the note. Empty answers are never sent, so an existing contact keeps the values it already has. The note says a receipt came in (type and
 * size only): there is never a file link, because receipts stay in private storage.
 */
export function buildContact(answers: OnboardingAnswers, fields: readonly GhlField[], extra: { reference: string; withFields?: boolean; receipt?: { kind: ReceiptKind; size: number } }): BuiltContact {
  const matched = matchLabels(fields, ONBOARDING_FIELD_LABELS);
  const customFields: BuiltContact["contact"]["customFields"] = [], unmapped: string[] = [], noted: [string, string][] = [];
  for (const entry of answerValues(answers)) {
    if (!entry.value.trim()) continue;
    const field = extra.withFields === false ? undefined : matched[entry.name][0];
    if (field) customFields.push({ id: field.id, field_value: entry.value });
    else { unmapped.push(entry.title); noted.push([entry.title, entry.value]); }
  }
  const phone = whatsappNumber(answers);
  const receipt = extra.receipt ? [`Receipt received (${receiptType(extra.receipt.kind).label}, ${formatBytes(extra.receipt.size)})`] : [];
  const note = [`Onboarding form ${extra.reference} approved in the portal`, ...receipt, "", ...noted.map(([title, value]) => `${title}: ${value}`)].join("\n");
  return {
    contact: { firstName: answers.firstName, lastName: answers.lastName, email: answers.playerEmail, ...(phone ? { phone } : {}), source: ONBOARDING_SOURCE, customFields },
    note, unmapped,
  };
}
