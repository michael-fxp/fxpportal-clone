import { staffPage } from "@/server/staff-page";

/** Issue #265: the Check-ins list, for admins and Recruitment staff (`checkins.manage`; the APIs check again). */
export default async function CheckinsLayout({ children }: { children: React.ReactNode }) {
  await staffPage("checkins.manage");
  return children;
}
