import { Skeleton } from "@fxp/design-system";
import { can } from "@/lib/permissions";
import { canViewApprovals } from "@/lib/player-approvals";
import { roleLine } from "@/lib/role-line";
import { sectionUser } from "@/server/app-gate";
import type { SectionGuard } from "@/server/app-gate";
import { approvalCards } from "@/server/approvals-panels";
import { db } from "@/server/db";
import { vatQueue } from "@/server/invoices";

/**
 * Issue #540 (PRD #535, decisions 3, 4 and 11): the streamed sections of the staff pages (Players, Approvals). Each sits in its own Suspense with a fitted placeholder and
 * runs the per-request guard (`sectionUser`; a test passes its own `guard`) itself. None rejects.
 */

/** The placeholder of a tab count: the size of a two-digit count, so the tab label does not move when the number arrives. */
export const COUNT_PLACEHOLDER = <Skeleton variant="block" width="2.4em" height={18} className="tab__count-skeleton" />;

/** Issue #540: the number after a tab label, or a dash when the read fails. */
const counted = async (read: () => Promise<readonly unknown[]>, event: string) =>
  read().then(rows => rows.length, () => { console.error(JSON.stringify({ event })); return "–"; });

/** The Card requests tab count: every open request for admins, a closer's own (plan 0108). */
export async function CardCount({ guard = sectionUser }: { guard?: SectionGuard } = {}) {
  const user = await guard({ unlocked: true });
  if (!user || !canViewApprovals(user)) return null;
  const database = await db();
  return counted(() => approvalCards(database, user), "approvals_cards_count_failed");
}

/** The VAT tab count (issue #176): the Potential VAT offers waiting for the tick. */
export async function VatCount({ guard = sectionUser }: { guard?: SectionGuard } = {}) {
  const user = await guard({ unlocked: true });
  if (!user || !canViewApprovals(user) || !can(user, "vat.queue")) return null;
  const database = await db();
  return counted(() => vatQueue(database), "approvals_vat_count_failed");
}

/**
 * Issue #356: the role line under the header comes from `can()` and the admin's reviewer settings, read from D1 (a failed read gives the line without them).
 * Issue #540: it runs the per-request guard itself (`sectionUser`; a test passes its own `guard`).
 */
export async function RoleLine({ guard = sectionUser }: { guard?: SectionGuard } = {}) {
  const user = await guard({ unlocked: true });
  if (!user || !can(user, "players.list")) return null;
  const settings = await (await db()).prepare("SELECT is_player_approver, is_funds_reviewer, is_funds_approver, is_vat_reviewer FROM account WHERE id = ?").bind(user.id)
    .first<{ is_player_approver: number; is_funds_reviewer: number; is_funds_approver: number; is_vat_reviewer: number }>()
    .catch(() => { console.error(JSON.stringify({ event: "players_role_line_failed" })); return null; });
  return roleLine({ ...user, isPlayerApprover: settings ? settings.is_player_approver === 1 : !!user.isPlayerApprover,
    fundsReviewer: settings?.is_funds_reviewer === 1, fundsApprover: settings?.is_funds_reviewer === 1 && settings.is_funds_approver === 1, vatReviewer: settings?.is_vat_reviewer === 1 });
}
