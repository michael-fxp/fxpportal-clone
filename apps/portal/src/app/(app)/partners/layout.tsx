import { staffPage } from "@/server/staff-page";

/** Issue #140: the Partners list is for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  await staffPage("partners.manage");
  return children;
}
