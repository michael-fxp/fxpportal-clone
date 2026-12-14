import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Skeleton } from "@fxp/design-system";
import { PlayersPage } from "@/components/players-page";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";
import { RoleLine } from "@/components/staff-page-sections";

export const dynamic = "force-dynamic";

/**
 * Players (plan 0064; it was Approved Players at /approved-players, plan 0038, and before that Player Management), for admins only (it is not a hub).
 * The old /approved-players address is gone (no redirect); onboarding lives in the Closers page (plan 0033).
 * Issue #540 (PRD #535): the header paints at once; the role line streams in its own Suspense with a one-line placeholder.
 */
export default async function Players() {
  const current = await session();
  if (!current || !can(current.user, "players.list")) redirect("/forbidden");
  const line = <Suspense fallback={<Skeleton variant="line" width="min(420px, 100%)" label="Loading your role" />}><RoleLine /></Suspense>;
  return (
    <div className="admin-grid">
      {/* Issue #153: the page reads its view from the URL (useSearchParams), so it renders inside Suspense; the heading is in the page header. */}
      <Suspense fallback={<h1>Players</h1>}><PlayersPage roleLine={line} /></Suspense>
    </div>
  );
}

