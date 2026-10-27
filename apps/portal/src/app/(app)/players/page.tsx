import { redirect } from "next/navigation";
import { PlayersPage } from "@/components/players-page";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/**
 * Player Portal Management, for admins only (it is no longer a hub). Onboarding lives in the Closers page (plan 0033), so the old `?section=onboarding`
 * link goes there.
 */
export default async function Players({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const current = await session();
  if (current?.user.role !== "admin") redirect("/forbidden");
  if ((await searchParams).section === "onboarding") redirect("/closers/onboarding");
  return (
    <div className="admin-grid">
      <div className="page-title"><p className="muted">Manage player profiles, statuses, and partner visibility.</p><h1>Player Management</h1></div>
      <PlayersPage />
    </div>
  );
}
