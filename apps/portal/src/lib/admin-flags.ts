import { euro } from "./payment-plan";

/**
 * Issue #592 (R3.1 spec 7.3): the six admin flags. One list, one title per kind (the spec's words); `server/admin-flags.ts` raises, lists and resolves them.
 * The kinds are also the CHECK of `admin_flags.kind` (migration 0111; a test keeps the two in step).
 */
export const ADMIN_FLAG_LABEL = {
  short_payment_over_tolerance: "Short payment over tolerance",
  checkins_missed_two: "Two check-ins missed in a row",
  decline_reason_review: "Decline reason waiting for review",
  matched_opportunity_declined: "Matched opportunity declined",
  second_payment_overdue: "Second payment overdue",
  payment_28_days_overdue: "Payment 28 days overdue: send written end notice",
} as const;
export type AdminFlagKind = keyof typeof ADMIN_FLAG_LABEL;
export const ADMIN_FLAG_KINDS = Object.keys(ADMIN_FLAG_LABEL) as AdminFlagKind[];
export const isAdminFlagKind = (value: unknown): value is AdminFlagKind => typeof value === "string" && value in ADMIN_FLAG_LABEL;

/** The staff text under each flag (notice, email and the Flags list). */
export const ADMIN_FLAG_BODY: Record<AdminFlagKind, string> = {
  short_payment_over_tolerance: "The payment is short by more than the tolerance. Open the player to see the balance, then contact them.",
  checkins_missed_two: "The player missed two check-ins in a row. Open Check-ins to follow up.",
  decline_reason_review: "A player gave a reason for declining a matched opportunity. Read it, then record Reason accepted or Guarantee ended.",
  matched_opportunity_declined: "A player declined an opportunity the team matched for them. Open the player to see which one.",
  second_payment_overdue: "The second payment is overdue. Open the registration to see the balance.",
  payment_28_days_overdue: "The balance is 28 days overdue. Send the written end notice.",
};

/** What happened, as `{ due_minor: 5000, received_minor: 4000, note: "…" }`: amounts in minor units (a key ending `_minor`), everything else text or a number. */
export type AdminFlagDetails = Record<string, string | number>;

const words = (key: string) => { const text = key.replace(/_minor$/, "").replaceAll("_", " "); return text.charAt(0).toUpperCase() + text.slice(1); };
/** The details as "Due: €50.00" lines, in the order they were raised. A key ending `_id` points at a record (the decline to decide on) and is not shown. */
export const adminFlagDetailLines = (details: AdminFlagDetails): string[] =>
  Object.entries(details).filter(([key]) => !key.endsWith("_id")).map(([key, value]) => `${words(key)}: ${key.endsWith("_minor") && typeof value === "number" ? euro(value) : value}`);

/** The `details_json` text as details; anything else is no details. */
export function parseAdminFlagDetails(text: string | null | undefined): AdminFlagDetails {
  try {
    const value: unknown = JSON.parse(text ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string | number] => typeof entry[1] === "string" || typeof entry[1] === "number")) : {};
  } catch { return {}; }
}

/** Where staff go from a flag to act on it: Check-ins for the check-in flag, else the registration; null for a flag with neither. */
export const adminFlagHref = (kind: AdminFlagKind, submissionId: string | null) => kind === "checkins_missed_two" ? "/checkins" : submissionId ? `/approvals/${encodeURIComponent(submissionId)}` : null;
/** The Flags page: the notice and email of a new flag open it. */
export const ADMIN_FLAGS_HREF = "/flags";
