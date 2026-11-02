import { UsersPage } from "@/components/users-page";
import { DEFAULT_PASSWORD } from "@/server/default-password";

/** Admin only (see `layout.tsx`). The default password is passed from here, so it is only ever in the page an admin gets. */
export default function Users() { return <UsersPage defaultPassword={DEFAULT_PASSWORD} />; }
