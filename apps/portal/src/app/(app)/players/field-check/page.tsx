import { FieldCheckPage } from "@/components/field-check-page";
import { db } from "@/server/db";
import { unmappedPlayers } from "@/server/field-check";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";

/** Players › Field check (issue #277): players whose positions or passports do not map to the lists. Admins only, like Players. Read only. */
export default async function PlayersFieldCheck() {
  await staffPage("players.list");
  const { rows, checked } = await unmappedPlayers(await db());
  return (
    <div className="admin-grid">
      <h1 className="sr-only">Field check</h1>
      <FieldCheckPage rows={rows} checked={checked} />
    </div>
  );
}
