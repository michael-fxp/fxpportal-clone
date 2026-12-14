import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert } from "@fxp/design-system";
import { PlayerMarketView } from "@/components/player-market";
import { session } from "@/server/auth";
import { flowDeps } from "@/server/payment-flow-runtime";
import { ownPlayerSteps } from "@/server/own-player-page";
import { playerMarket } from "@/server/market";
import { playerIsLive } from "@/server/player-stage";
import { can } from "@/lib/permissions";
import { pageHeld } from "@/server/app-gate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Market · FUTXPERFORM" };

/**
 * Issue #230: the live player's Market tab (Premium Directions screen 09): the status timeline with dates, the markets FXP is working and the club feedback.
 * Players only; a player whose profile is not live yet goes to Home (the tab shows only once live, #229). A failed read shows an error, never another player's data.
 */
export default async function PlayerMarket() {
  // Issue #537 (PRD #535, decision 11): while a gate holds the pages the layout shows the gate, not this page, and Next.js still renders it into the payload: read nothing.
  if (await pageHeld()) return null;
  const current = await session();
  if (!current || !can(current.user, "player.self")) redirect("/");
  const deps = await flowDeps();
  if (!(await playerIsLive(deps.database, current.user.id, await ownPlayerSteps()))) redirect("/player/home");
  const market = await playerMarket(deps.database, current.user.id, deps.zone).catch(() => { console.error(JSON.stringify({ event: "player_market_failed" })); return null; });
  if (!market) return <div className="admin-grid"><h1 className="sr-only">Market</h1><Alert tone="error">Your market could not be loaded. Try again.</Alert></div>;
  return <PlayerMarketView market={market} />;
}
