import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PlayersPage } from "@/components/players-page";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";
import { roleLine } from "@/lib/role-line";
import { db } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Players (plan 0064; it was Approved Players at /approved-players, plan 0038, and before that Player Management), for admins only (it is not a hub).
 * The old /approved-players address is gone (no redirect); onboarding lives in the Closers page (plan 0033).
 * Issue #356: the role line under the header comes from `can()` and the admin's reviewer settings, read from D1 (a failed read gives the line without them).
 */
export default async function Players() {
  const current = await session();
  if (!current || !can(current.user, "players.list")) redirect("/forbidden");
  const settings = await (await db()).prepare("SELECT is_player_approver, is_funds_reviewer, is_funds_approver, is_vat_reviewer FROM account WHERE id = ?").bind(current.user.id)
    .first<{ is_player_approver: number; is_funds_reviewer: number; is_funds_approver: number; is_vat_reviewer: number }>()
    .catch(() => { console.error(JSON.stringify({ event: "players_role_line_failed" })); return null; });
  const line = roleLine({ ...current.user, isPlayerApprover: settings ? settings.is_player_approver === 1 : !!current.user.isPlayerApprover,
    fundsReviewer: settings?.is_funds_reviewer === 1, fundsApprover: settings?.is_funds_reviewer === 1 && settings.is_funds_approver === 1, vatReviewer: settings?.is_vat_reviewer === 1 });
  return (
    <div className="admin-grid">
      {/* Issue #153: the page reads its view from the URL (useSearchParams), so it renders inside Suspense; the heading is in the page header. */}
      <Suspense fallback={<h1>Players</h1>}><PlayersPage roleLine={line} /></Suspense>
    </div>
  );
}
