import { UsersPage } from "@/components/users-page";
import { staffPage } from "@/server/staff-page";

/** Admin only (see `layout.tsx`). */
export default async function Users() {
  await staffPage("users.manage");
  return <UsersPage />;
}
