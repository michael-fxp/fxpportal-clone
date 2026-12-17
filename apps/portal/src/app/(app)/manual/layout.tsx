import { staffPage } from "@/server/staff-page";

/** The User Manual is for admins only (plan 0099). */
export default async function ManualLayout({ children }: { children: React.ReactNode }) {
  await staffPage("manual.view");
  return children;
}
