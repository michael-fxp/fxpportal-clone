import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Alert, Icon } from "@fxp/design-system";
import { PlayerDetail } from "@/components/player-detail";
import type { PlayerDetail as Detail } from "@/lib/player-detail";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { GhlError, ghlConfig } from "@/server/ghl";
import { getPlayerDetail } from "@/server/player-detail";

export const dynamic = "force-dynamic";

/**
 * Player Detail (plan 0068): one player by GHL contact ID, for admins only (same rule as /players). Rendered on the server once; the tabs switch in the browser.
 * An unknown ID, or a contact of another type, is the not-found page. Read only: nothing is written to GHL or D1 and no email is sent.
 */
export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (current?.user.role !== "admin") redirect("/forbidden");
  let detail: Detail | undefined, failure = "";
  try { detail = await getPlayerDetail(await ghlConfig(), await db(), (await params).id); }
  catch (error) {
    failure = error instanceof GhlError ? error.message : "The player could not be loaded. Try again.";
    if (!(error instanceof GhlError)) console.error(JSON.stringify({ event: "player_detail_page_failed" }));
  }
  if (failure) return <div className="admin-grid"><div className="page-title"><Link className="back-link" href="/players"><Icon name="left" size={16} /> Back to Players</Link><h1>Player</h1></div><Alert tone="error">{failure}</Alert></div>;
  if (!detail) notFound();
  return <PlayerDetail detail={detail} now={Date.now()} />;
}
