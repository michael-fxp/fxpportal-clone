import { redirect } from "next/navigation";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

/** The User Manual is for admins only (plan 0099). */
export default async function ManualLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current || !can(current.user, "manual.view")) redirect("/forbidden");
  return children;
}
