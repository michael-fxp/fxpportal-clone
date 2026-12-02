import type { Player } from "./players";

/**
 * Issue #356: what needs fixing on a Players row. Pure: it reads no database. The table, the cards, CSV and Copy, the `issues` filter and sort, and Needs Attention all
 * use this one function, so they always agree.
 *
 * An **issue** is a data gap (the player record lacks something). A **critical** item is a blocker:
 * - `paid_locked`: a new-flow registration has funds received but no GHL contact (issue #355), so the player cannot be approved.
 * - `video_broken`: the newest video's files are missing (Video column "Broken").
 * - `payment_overdue`: the Payment column says "Overdue" (flow 1: an instalment past its date and not paid; flow 2: the overdue flag set and not cleared).
 * - `onboard_by_passed`: `onboardingOverdue()` (lib/onboard-by.ts): paid, not complete, after the onboard-by date.
 * Data gaps are checked on players only: a registration not approved yet has no passport, positions, date of birth or level by design, and no record to edit.
 */
export const ISSUE_CODES = ["passport_missing", "position_missing", "dob_missing", "level_missing"] as const;
export const CRITICAL_CODES = ["paid_locked", "video_broken", "payment_overdue", "onboard_by_passed"] as const;
export type IssueCode = typeof ISSUE_CODES[number] | typeof CRITICAL_CODES[number];
export type Issue = { code: IssueCode; label: string; href: string };
export type PlayerIssues = { issues: Issue[]; critical: Issue[] };

export const ISSUE_LABELS: Record<IssueCode, string> = {
  passport_missing: "Passport not recorded", position_missing: "No positions", dob_missing: "Date of birth missing", level_missing: "Level not set",
  paid_locked: "Paid but locked: not in GHL", video_broken: "Video broken: files missing", payment_overdue: "Payment overdue", onboard_by_passed: "Onboard-by date passed",
};

/** Facts read from D1 for the critical rules (`server/players-store.ts` reads them once per request for every row). */
export type IssueFacts = {
  /** A new-flow registration with funds received and no GHL contact. */
  paidLocked?: boolean;
  /** `onboardingOverdue()` is true for the row's newest new-flow registration. */
  onboardByPassed?: boolean;
  /** That registration's ID, for the Approvals link. */
  submissionId?: string | null;
};
export type IssueInput = { player: Pick<Player, "id" | "registration" | "passportRegion" | "positions" | "age" | "level" | "payment" | "video">; facts?: IssueFacts };

const encode = encodeURIComponent;

/** The row's issues and critical items, each with the place to fix it. Critical items are listed in `CRITICAL_CODES` order, issues in `ISSUE_CODES` order. */
export function playerIssues({ player, facts = {} }: IssueInput): PlayerIssues {
  const record = player.registration ? `/approvals/${encode(player.id)}` : `/players/${encode(player.id)}`;
  const approvals = facts.submissionId ? `/approvals/${encode(facts.submissionId)}` : record;
  const item = (code: IssueCode, href: string): Issue => ({ code, label: ISSUE_LABELS[code], href });
  const issues: Issue[] = [], critical: Issue[] = [];
  if (!player.registration) {
    const edit = `${record}?edit=1`;
    if (!player.passportRegion) issues.push(item("passport_missing", edit));
    // An older snapshot with positions but no main/secondary split is not a gap.
    if (!player.positions.length) issues.push(item("position_missing", edit));
    if (player.age === null) issues.push(item("dob_missing", edit));
    if (!player.level) issues.push(item("level_missing", edit));
  }
  if (facts.paidLocked) critical.push(item("paid_locked", approvals));
  if (player.video === "Broken") critical.push(item("video_broken", `${record}?tab=video`));
  if (player.payment?.state === "Overdue") critical.push(item("payment_overdue", player.registration ? record : `${record}?tab=payments`));
  if (facts.onboardByPassed) critical.push(item("onboard_by_passed", approvals));
  return { issues, critical };
}

/** Every item, critical first (the popover's order). */
export const allIssues = (found: PlayerIssues | undefined) => found ? [...found.critical, ...found.issues] : [];
/** The CSV and Copy text: the labels joined with "; ", critical items first. "" for none. */
export const issuesText = (found: PlayerIssues | undefined) => allIssues(found).map(item => item.label).join("; ");

export type IssuesFilter = "" | "any" | "critical";
/** Whether a row passes the `issues` filter: `any` is one item or more, `critical` one critical item or more. */
export function matchesIssues(found: PlayerIssues | undefined, filter: IssuesFilter): boolean {
  if (!filter) return true;
  if (!found) return false;
  return filter === "critical" ? found.critical.length > 0 : found.critical.length + found.issues.length > 0;
}
