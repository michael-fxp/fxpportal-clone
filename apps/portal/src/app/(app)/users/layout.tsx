import { staffPage } from "@/server/staff-page";

/** User management is for admins only. */
export default async function UsersLayout({ children }: { children: React.ReactNode }) {
  await staffPage("users.manage");
  return children;
}
