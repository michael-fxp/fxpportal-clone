import { staffPage } from "@/server/staff-page";

/** Issue #462: the Opportunity Bank holds pay, so only admins and Recruitment staff (`opportunities.manage`) open it; the API checks again. */
export default async function OpportunityBankLayout({ children }: { children: React.ReactNode }) {
  await staffPage("opportunities.manage");
  return children;
}
