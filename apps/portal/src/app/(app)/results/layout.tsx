import { redirect } from "next/navigation";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

/** Issues #179 and #184: the unpaid journey's admin tables are for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current || !can(current.user, "results.manage")) redirect("/forbidden");
  return children;
}
