import { staffPage } from "@/server/staff-page";

/** Issue #179: the Opportunities log, for admins and Recruitment staff (issue #274, `opportunities.manage`; the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  await staffPage("opportunities.manage");
  return children;
}
