import { redirect } from "next/navigation";
import { PlayerImportPage } from "@/components/player-import-page";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Players › Import from GHL (plan 0083, issue #532): the one-time seed from the workbook, then import by email. Admins only, like Players. */
export default async function PlayersImport() {
  const current = await session();
  if (!current || !can(current.user, "players.list")) redirect("/forbidden");
  return <PlayerImportPage />;
}
