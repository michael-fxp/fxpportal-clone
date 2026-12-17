import type { Metadata } from "next";
import { Alert } from "@fxp/design-system";
import { CheckinForm } from "@/components/checkin-form";
import { playerForPage } from "@/server/portal-page";
import { db } from "@/server/db";
import { playerCheckin } from "@/server/checkins";
import { pageHeld } from "@/server/app-gate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Check-in · FUTXPERFORM" };

/** Issue #265: the player's bi-weekly check-in. Players only; the check-in is the session account's own. A failed read shows an error. */
export default async function PlayerCheckin() {
  // Issue #537 (PRD #535, decision 11): while a gate holds the pages the layout shows the gate, not this page, and Next.js still renders it into the payload: read nothing.
  if (await pageHeld()) return null;
  const { player } = await playerForPage();
  const checkin = await playerCheckin(await db(), player.id).then(value => ({ value }), () => { console.error(JSON.stringify({ event: "player_checkin_page_failed" })); return null; });
  if (!checkin) return <div className="admin-grid"><h1 className="sr-only">Check-in</h1><Alert tone="error">Your check-in could not be loaded. Try again.</Alert></div>;
  return <CheckinForm checkin={checkin.value} />;
}
