import { redirect } from "next/navigation";
import { PlayersSections } from "@/components/players-sections";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Player Portal Management, for admins only (it is no longer a hub). */
export default async function Players({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const current = await session();
  if (current?.user.role !== "admin") redirect("/forbidden");
  const section = (await searchParams).section === "onboarding" ? "onboarding" : "management";
  return <PlayersSections admin section={section} />;
}
