import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert } from "@fxp/design-system";
import { CheckinForm } from "@/components/checkin-form";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { playerCheckin } from "@/server/checkins";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Check-in · FUTXPERFORM" };

/** Issue #265: the player's bi-weekly check-in. Players only; the check-in is the session account's own. A failed read shows an error. */
export default async function PlayerCheckin() {
  const current = await session();
  if (!current || !can(current.user, "player.self")) redirect("/");
  const checkin = await playerCheckin(await db(), current.user.id).then(value => ({ value }), () => { console.error(JSON.stringify({ event: "player_checkin_page_failed" })); return null; });
  if (!checkin) return <div className="admin-grid"><h1 className="sr-only">Check-in</h1><Alert tone="error">Your check-in could not be loaded. Try again.</Alert></div>;
  return <CheckinForm checkin={checkin.value} />;
}
