import { PlayerImportPage } from "@/components/player-import-page";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";

/** Players › Import from GHL (plan 0083, issue #532): the one-time seed from the workbook, then import by email. Admins only, like Players. */
export default async function PlayersImport() {
  await staffPage("players.list");
  return <PlayerImportPage />;
}
