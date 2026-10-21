import { redirect } from "next/navigation";
import { PlayersPage } from "@/components/players-page";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Player Portal Management. Admins and staff with the Player Management hub. */
export default async function Players() {
  const current = await session();
  if (!current?.user.hubs.includes("player_management")) redirect("/forbidden");
  return <PlayersPage />;
}
