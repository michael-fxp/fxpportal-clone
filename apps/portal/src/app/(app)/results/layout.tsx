import { staffPage } from "@/server/staff-page";

/** Issues #179 and #184: the unpaid journey's admin tables are for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  await staffPage("results.manage");
  return children;
}
