import { redirect } from "next/navigation";
import { PlayersPage } from "@/components/players-page";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/**
 * Players (plan 0064; it was Approved Players at /approved-players, plan 0038, and before that Player Management), for admins only (it is not a hub).
 * The old /approved-players address is gone (no redirect); onboarding lives in the Closers page (plan 0033).
 */
export default async function Players() {
  const current = await session();
  if (current?.user.role !== "admin") redirect("/forbidden");
  return (
    <div className="admin-grid">
      <div className="page-title"><p className="muted">Manage player profiles, statuses, and partner visibility.</p><h1>Players</h1></div>
      <PlayersPage />
    </div>
  );
}
