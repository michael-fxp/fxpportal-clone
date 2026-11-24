import { redirect } from "next/navigation";
import { session } from "@/server/auth";

/** Issues #179 and #184: the unpaid journey's admin tables are for admins only (the API checks again). */
export default async function AdminOnlyLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (current?.user.role !== "admin") redirect("/forbidden");
  return children;
}
