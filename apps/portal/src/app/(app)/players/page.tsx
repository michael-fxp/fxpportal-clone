import { redirect } from "next/navigation";
import { PlayersSections } from "@/components/players-sections";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Player Portal Management. Admins and staff with the Player Management hub; the Onboarding Player section is for admins only. */
export default async function Players({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const current = await session();
  if (!current?.user.hubs.includes("player_management")) redirect("/forbidden");
  const admin = current.user.role === "admin";
  // Staff asking for the onboarding section get the player list: the API refuses them as well.
  const section = admin && (await searchParams).section === "onboarding" ? "onboarding" : "management";
  return <PlayersSections admin={admin} section={section} />;
}
