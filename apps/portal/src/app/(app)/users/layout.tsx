import { redirect } from "next/navigation";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

/** User management is for admins only. */
export default async function UsersLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current || !can(current.user, "users.manage")) redirect("/forbidden");
  return children;
}
