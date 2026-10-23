import { RESPONDENT_ROLES, formatBytes, paymentChannelLabel, paymentPlanLabel, receiptType, whatsappNumber, withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers, ReceiptKind } from "@/lib/onboarding";
import { matchLabels } from "@/lib/players";
import type { GhlField } from "@/lib/players";

/**
 * GHL mapping of an approved submission. Only player approval writes to GHL (see player-approvals.ts); this file is pure, so it is tested without network.
 * Approval adds the `pro_pathway` tag so the player lands in the Onboarding tab of Player Portal Management.
 */
export const APPROVAL_TAG = "pro_pathway";
export const ONBOARDING_SOURCE = "Portal onboarding form";

/**
 * GHL custom-field labels per answer, best match first (matched like the Players columns, see matchLabels). Missing fields are skipped and the answer
 * goes into the note instead. Plan 0025 lists the labels; the ones its table marks "confirm" (Program, Payment method, Payment Plan) are data here,
 * so they can be changed without touching code once the location's fields and dropdown options are checked.
 */
export const ONBOARDING_FIELD_LABELS = {
  program: ["Program", "Program Type", "Package"],
  paymentChannel: ["Payment Channel", "Payment Method", "Payment Provider"],
  respondentRole: ["Form Completed By", "Respondent Role"],
  guardianEmail: ["Guardian Email", "Guardian's Email", "Parent Email"],
  currency: ["Main Currency", "FXP Last Payment Currency"],
  paymentPlan: ["Payment Plan"],
  amountPaid: ["FXP Last Payment Amount"],
  paymentDate: ["FXP Last Payment Date"],
  paymentNotes: ["FXP Payment Note"],
} as const;
type FieldName = keyof typeof ONBOARDING_FIELD_LABELS;

const roleLabel = (value: string) => RESPONDENT_ROLES.find(item => item.value === value)?.label ?? value;

/** What each answer holds and how it is named in the note. Entries without a field name have no GHL field (plan 0025) and are always noted. */
function answerValues(a: OnboardingAnswers): { name?: FieldName; title: string; value: string }[] {
  const money = (value: string) => (value ? [a.currency, value].filter(Boolean).join(" ") : "");
  return [
    { name: "program", title: "Program", value: a.program },
    { name: "paymentChannel", title: "Payment method", value: paymentChannelLabel(a.paymentChannel) },
    { name: "respondentRole", title: "Form completed by", value: roleLabel(a.respondentRole) },
    { name: "guardianEmail", title: "Guardian email", value: a.guardianEmail },
    { name: "paymentPlan", title: "Payment plan", value: paymentPlanLabel(a.paymentPlan) },
    { name: "currency", title: "Currency", value: a.currency },
    { title: "Total program price", value: money(a.totalPrice) },
    { name: "amountPaid", title: "Amount paid", value: a.amountPaid },
    { name: "paymentDate", title: "Payment date", value: a.paymentDate },
    { name: "paymentNotes", title: "Payment notes", value: a.paymentNotes },
  ];
}

/** How the approval found the contact it writes to. `guardian` means the record may be the guardian's own or a sibling's. */
export type ContactMatch = "player" | "guardian" | "none";
export const GUARDIAN_MATCH_NOTE = "Matched by guardian email: the contact's name and email were left as they were.";

export type BuiltContact = {
  contact: { firstName?: string; lastName?: string; email?: string; phone?: string; source: string; customFields: { id: string; field_value: string }[] };
  note: string;
  /** Titles of the answers that matched no GHL field. */
  unmapped: string[];
};

/**
 * Contact body for the create or update and the note text. Answers with a matching custom field (by label) become field values; the rest go
 * into the note. Empty answers are never sent, so an existing contact keeps the values it already has. A contact found only through the guardian email
 * gets no name or email (the record may not be the player's), and the note says so. Dropdown and date fields receive the display string
 * ("Full", "2026-10-21"): GHL's accepted shape for them is not confirmed, and a refusal is retried without fields by the caller.
 * The note says a receipt came in (type and size only): there is never a file link, because receipts stay in private storage.
 */
export function buildContact(stored: Partial<OnboardingAnswers>, fields: readonly GhlField[], extra: { reference: string; withFields?: boolean; receipt?: { kind: ReceiptKind; size: number }; matchedBy?: ContactMatch }): BuiltContact {
  const answers = withDefaults(stored);
  const matched = matchLabels(fields, ONBOARDING_FIELD_LABELS);
  const customFields: BuiltContact["contact"]["customFields"] = [], unmapped: string[] = [], noted: [string, string][] = [];
  for (const entry of answerValues(answers)) {
    if (!entry.value.trim()) continue;
    const field = extra.withFields === false || !entry.name ? undefined : matched[entry.name][0];
    if (field) customFields.push({ id: field.id, field_value: entry.value });
    else { unmapped.push(entry.title); noted.push([entry.title, entry.value]); }
  }
  const phone = whatsappNumber(answers);
  const guardianMatch = extra.matchedBy === "guardian";
  const receipt = extra.receipt ? [`Receipt received (${receiptType(extra.receipt.kind).label}, ${formatBytes(extra.receipt.size)})`] : [];
  const note = [`Onboarding form ${extra.reference} approved in the portal`, ...(guardianMatch ? [GUARDIAN_MATCH_NOTE] : []), ...receipt, "", ...noted.map(([title, value]) => `${title}: ${value}`)].join("\n");
  const identity = guardianMatch ? {} : { firstName: answers.firstName, lastName: answers.lastName, email: answers.playerEmail };
  return {
    contact: { ...identity, ...(phone ? { phone } : {}), source: ONBOARDING_SOURCE, customFields },
    note, unmapped,
  };
}
