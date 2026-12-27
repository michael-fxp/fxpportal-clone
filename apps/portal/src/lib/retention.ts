/**
 * Issue #279: how long each kind of data is kept. The ONE config module for retention periods; `docs/1-operations-and-portal-specs/data-retention.md` is the written table.
 * Every period except the On hold rule (#85, owner decision) is `null`: "to confirm" with the owner, or no time limit for the referral applications (#787, owner decision). A `null`
 * period is never due, so nothing is removed until FXP confirms a value. Nothing in this module deletes data: `retentionDue` only answers whether a record is past its period, for a future job or a staff report.
 */
export type RetentionRule = {
  key: string;
  what: string;
  /** Days after `from`. null: never due, because the owner has not confirmed a period or (status "confirmed") decided on no time limit. */
  days: number | null;
  from: string;
  why: string;
  status: "confirmed" | "to confirm";
};

export const RETENTION_RULES: readonly RetentionRule[] = [
  { key: "on_hold", what: "On hold applications (answers, emails, receipts)", days: 180, from: "the On hold decision", why: "Issue #85, owner decision 12 Nov 2026. Already runs daily (server/on-hold-purge.ts).", status: "confirmed" },
  { key: "unpaid_offer", what: "Unpaid offers (registration, plan, letter)", days: null, from: "the offer expiry", why: "To confirm with the owner.", status: "to confirm" },
  { key: "paid_player", what: "Paid players' profile, CV, photos and clips", days: null, from: "the end of the program", why: "To confirm with the owner.", status: "to confirm" },
  { key: "referral_applications", what: "Applications through a referral link (email, phone, who referred them)", days: null, from: "the application", why: "Issue #795. Needed for the referral rewards, friends who never join included. No time limit, erased on request: owner decision (issue #787).", status: "confirmed" },
  { key: "referral_rewards", what: "Referral rewards, what was paid or used of them, and paid upgrades", days: null, from: "the reward being paid out, used or expired", why: "Issue #796. Proof of what was owed and paid; no name, email or phone. To confirm with the owner's accountant.", status: "to confirm" },
  { key: "invoices", what: "Invoices, payment ledger and amounts", days: null, from: "the invoice date", why: "Tax and accounting law (period to confirm with the owner's accountant).", status: "to confirm" },
  { key: "consents", what: "Privacy consent records", days: null, from: "the end of the relationship", why: "Proof of consent (period to confirm).", status: "to confirm" },
  { key: "deletion_requests", what: "Deletion requests and their log", days: null, from: "the request being handled", why: "Proof the request was handled (period to confirm).", status: "to confirm" },
  { key: "sign_in_history", what: "Sign-in history (IP address, device)", days: null, from: "the sign-in", why: "Account security (period to confirm).", status: "to confirm" },
];

export const retentionRule = (key: string) => RETENTION_RULES.find(rule => rule.key === key) ?? null;

/** True when a record that started its period at `from` (ISO) is past the rule's period at `now`. A rule "to confirm" (days null) is never due. */
export function retentionDue(rule: Pick<RetentionRule, "days">, from: string | null | undefined, now = Date.now()): boolean {
  if (rule.days === null || !from) return false;
  const start = Date.parse(from);
  return Number.isFinite(start) && now - start >= rule.days * 86_400_000;
}
