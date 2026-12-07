import { redirect } from "next/navigation";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

/** Issue #462: the Opportunity Bank holds pay, so only admins and Recruitment staff (`opportunities.manage`) open it; the API checks again. */
export default async function OpportunityBankLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current || !can(current.user, "opportunities.manage")) redirect("/forbidden");
  return children;
}
