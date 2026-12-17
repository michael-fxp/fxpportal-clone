import { staffPage } from "@/server/staff-page";

/** Issue #275: the activity log of all players is for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  await staffPage("activity.view");
  return children;
}
