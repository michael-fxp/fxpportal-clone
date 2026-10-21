import { redirect } from "next/navigation";
import { session } from "@/server/auth";

/** User management is for admins only. */
export default async function UsersLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (current?.user.role !== "admin") redirect("/forbidden");
  return children;
}
