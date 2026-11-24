import { redirect } from "next/navigation";
import { session } from "@/server/auth";

/** Issue #199: the Line library is for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (current?.user.role !== "admin") redirect("/forbidden");
  return children;
}
