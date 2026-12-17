import { staffPage } from "@/server/staff-page";

/** Issue #199: the Line library is for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  await staffPage("lineLibrary.manage");
  return children;
}
