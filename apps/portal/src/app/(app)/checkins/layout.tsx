import { redirect } from "next/navigation";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

/** Issue #265: the Check-ins list, for admins and Recruitment staff (`checkins.manage`; the APIs check again). */
export default async function CheckinsLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current || !can(current.user, "checkins.manage")) redirect("/forbidden");
  return children;
}
