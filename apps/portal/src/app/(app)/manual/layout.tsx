import { redirect } from "next/navigation";
import { session } from "@/server/auth";

/** The User Manual is for admins only (plan 0099). */
export default async function ManualLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (current?.user.role !== "admin") redirect("/forbidden");
  return children;
}
