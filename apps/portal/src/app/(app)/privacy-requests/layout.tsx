import { staffPage } from "@/server/staff-page";

/** Issue #279: the deletion requests are for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  await staffPage("privacy.requests");
  return children;
}
