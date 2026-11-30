import { redirect } from "next/navigation";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

/** Issue #140: the Partners list is for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current || !can(current.user, "partners.manage")) redirect("/forbidden");
  return children;
}
