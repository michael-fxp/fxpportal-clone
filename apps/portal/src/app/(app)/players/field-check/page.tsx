import { redirect } from "next/navigation";
import { FieldCheckPage } from "@/components/field-check-page";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { unmappedPlayers } from "@/server/field-check";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Players › Field check (issue #277): players whose positions or passports do not map to the lists. Admins only, like Players. Read only. */
export default async function PlayersFieldCheck() {
  const current = await session();
  if (!current || !can(current.user, "players.list")) redirect("/forbidden");
  const { rows, checked } = await unmappedPlayers(await db());
  return (
    <div className="admin-grid">
      <h1 className="sr-only">Field check</h1>
      <FieldCheckPage rows={rows} checked={checked} />
    </div>
  );
}
