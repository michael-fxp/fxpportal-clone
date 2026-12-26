import { staffPage } from "@/server/staff-page";

/** Issue #797: who referred whom and what they earned, for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  await staffPage("referrals.manage");
  return children;
}
