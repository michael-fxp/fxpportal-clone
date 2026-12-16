import { redirect } from "next/navigation";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

/** Issue #592: the Flags list, for admins (`flags.manage`; the Resolve route checks again). */
export default async function FlagsLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current || !can(current.user, "flags.manage")) redirect("/forbidden");
  return children;
}
