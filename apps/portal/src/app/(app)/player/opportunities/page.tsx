import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert } from "@fxp/design-system";
import { PlayerOpportunitiesView } from "@/components/player-opportunities";
import { session } from "@/server/auth";
import { flowDeps } from "@/server/payment-flow-runtime";
import { ownPlayerProfile, ownPlayerSteps } from "@/server/own-player-page";
import { fitContext, playerOpportunities } from "@/server/opportunity-requests";
import { recordPortalPresentations, shownSentence } from "@/server/opportunity-record";
import { playerIsLive } from "@/server/player-stage";
import { can } from "@/lib/permissions";
import { pageHeld } from "@/server/app-gate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Opportunities · FUTXPERFORM" };

/**
 * Issue #231: the live player's Opportunities tab (Premium Directions screen 10): LIVE OPPORTUNITIES, CLUBS LOOKING NOW, the tabs Fits me, All and Requested.
 * Players only; a player whose profile is not live yet goes to Home (the tab shows only once live, #229). `?tab=requested` opens the Requested tab (the bell's link).
 * A failed read shows an error, never another player's data.
 * Issue #593: a Matched opportunity (staff matched it to the player) carries the tag "Matched for you" and, in Requested, the decline step on Not interested.
 */
export default async function PlayerOpportunities({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  // Issue #537 (PRD #535, decision 11): while a gate holds the pages the layout shows the gate, not this page, and Next.js still renders it into the payload: read nothing.
  if (await pageHeld()) return null;
  const current = await session();
  if (!current || !can(current.user, "player.self")) redirect("/");
  const deps = await flowDeps();
  if (!(await playerIsLive(deps.database, current.user.id, await ownPlayerSteps()))) redirect("/player/home");
  const tab = (await searchParams).tab;
  const data = await fitContext(deps.database, current.user.id, await ownPlayerProfile(), deps.zone, Date.now())
    .then(context => playerOpportunities(deps.database, current.user.id, context, { zone: deps.zone }))
    .catch(() => { console.error(JSON.stringify({ event: "player_opportunities_failed" })); return null; });
  if (!data) return <div className="admin-grid"><h1 className="sr-only">Opportunities</h1><Alert tone="error">Your opportunities could not be loaded. Try again.</Alert></div>;
  // Issue #593 (spec 7.1): the opportunities shown on Fits me, the first tab, are on record as shown in the portal (first time only; a repeat writes nothing). A failed write never reaches the player.
  await recordPortalPresentations(deps.database, current.user.id, data.fits.map(card => ({ id: card.id, shown: shownSentence(card) })), new Date().toISOString());
  return <PlayerOpportunitiesView data={data} initialTab={tab === "requested" || tab === "all" ? tab : "fits"} />;
}
