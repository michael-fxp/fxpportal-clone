import { can } from "./permissions";
import type { PermissionUser } from "./permissions";

/**
 * Issue #356: the one-line "what you can do here" under the Players header, built from `can()` and the user's reviewer settings (no fixed text per person).
 * The Players page is admin only (`players.list`), so only the admin lines show there today; the closer and partner lines are ready for when it opens to them.
 * Examples: "Admin: you can edit players, set managers and export." and "Admin · player approver · funds reviewer: you can approve players and confirm payments."
 */
const ROLE_NAMES: Record<string, string> = { admin: "Admin", staff: "Staff", closer: "Closer", partner: "Partner", player: "Player", parent: "Parent" };

const SCOPED_LINES: Record<string, string> = { closer: "Closer: you see only players you onboarded.", partner: "Partner: you see only players assigned to you." };

/** "a", "a and b", "a, b and c". */
export const joinAnd = (parts: readonly string[]) => parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

export function roleLine(user: PermissionUser | null | undefined): string {
  if (!user) return "";
  const role = ROLE_NAMES[user.role] ?? user.role;
  // Closers and partners see only their own players (the scope their pages already apply).
  const scoped = SCOPED_LINES[user.role];
  if (scoped) return scoped;
  if (!can(user, "players.list")) return can(user, "players.detail") ? `${role}: you see the player pages your hubs allow.` : "";
  // The settings each give one more thing to do; with none, the admin line says what every admin can do here.
  const settings: [label: string, ability: string, on: boolean][] = [
    ["player approver", "approve players", can(user, "approvals.decide")],
    ["funds reviewer", "confirm payments", can(user, "funds.review")],
    ["funds approver", "approve payment exceptions", can(user, "funds.approve")],
    ["VAT reviewer", "decide VAT", can(user, "vat.review")],
  ];
  const on = settings.filter(([, , has]) => has);
  if (!on.length) return `${role}: you can edit players, set managers and export.`;
  return `${[role, ...on.map(([label]) => label)].join(" · ")}: you can ${joinAnd(on.map(([, ability]) => ability))}.`;
}
