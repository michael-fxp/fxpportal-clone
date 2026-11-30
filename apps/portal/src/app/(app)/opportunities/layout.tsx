import { redirect } from "next/navigation";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

/** Issue #179: the Opportunities log, for admins and Recruitment staff (issue #274, `opportunities.manage`; the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current || !can(current.user, "opportunities.manage")) redirect("/forbidden");
  return children;
}
