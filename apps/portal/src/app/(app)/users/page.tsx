import { UsersPage } from "@/components/users-page";
import { defaultPassword } from "@/server/default-password";
import { staffPage } from "@/server/staff-page";

/** Admin only (see `layout.tsx`). The default password is passed from here, so it is only ever in the page an admin gets. */
export default async function Users() {
  await staffPage("users.manage");
  return <UsersPage defaultPassword={defaultPassword()} />;
}
