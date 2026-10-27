import { redirect } from "next/navigation";
import { PlayersPage } from "@/components/players-page";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/**
 * Approved Players (plan 0038; it was Players, then Player Management), for admins only (it is not a hub). The old `/players` address redirects here
 * (see `players/page.tsx`); onboarding lives in the Closers page (plan 0033).
 */
export default async function ApprovedPlayers() {
  const current = await session();
  if (current?.user.role !== "admin") redirect("/forbidden");
  return (
    <div className="admin-grid">
      <div className="page-title"><p className="muted">Manage player profiles, statuses, and partner visibility.</p><h1>Approved Players</h1></div>
      <PlayersPage />
    </div>
  );
}
