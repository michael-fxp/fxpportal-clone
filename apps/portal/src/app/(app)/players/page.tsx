import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PlayersPage } from "@/components/players-page";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/**
 * Players (plan 0064; it was Approved Players at /approved-players, plan 0038, and before that Player Management), for admins only (it is not a hub).
 * The old /approved-players address is gone (no redirect); onboarding lives in the Closers page (plan 0033).
 */
export default async function Players() {
  const current = await session();
  if (!current || !can(current.user, "players.list")) redirect("/forbidden");
  return (
    <div className="admin-grid">
      {/* Issue #153: the page reads its view from the URL (useSearchParams), so it renders inside Suspense; the heading is in the page header. */}
      <Suspense fallback={<h1>Players</h1>}><PlayersPage /></Suspense>
    </div>
  );
}
