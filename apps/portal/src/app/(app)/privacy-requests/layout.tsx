import { redirect } from "next/navigation";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

/** Issue #279: the deletion requests are for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current || !can(current.user, "privacy.requests")) redirect("/forbidden");
  return children;
}
