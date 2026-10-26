import { redirect } from "next/navigation";
import { CloserDashboard } from "@/components/closer-dashboard";
import { canUseCloserDashboard } from "@/lib/hubs";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Closer Dashboard (plan 0031) for admins and closers. Other roles go to /forbidden; the API checks every request. */
export default async function Closers() {
  const current = await session();
  if (!current?.user || !canUseCloserDashboard(current.user.role)) redirect("/forbidden");
  return <CloserDashboard />;
}
