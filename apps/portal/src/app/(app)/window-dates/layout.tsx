import { staffPage } from "@/server/staff-page";

/** Issue #179: the unpaid journey's admin tables are for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  await staffPage("windowDates.manage");
  return children;
}
