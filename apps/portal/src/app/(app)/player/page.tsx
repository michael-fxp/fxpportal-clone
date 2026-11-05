import { redirect } from "next/navigation";
import { Alert, Card } from "@fxp/design-system";
import { PlayerDetail } from "@/components/player-detail";
import type { PlayerDetail as Detail } from "@/lib/player-detail";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { GhlError, ghlConfig } from "@/server/ghl";
import { getOwnPlayerDetail } from "@/server/player-detail";

export const dynamic = "force-dynamic";

/**
 * The player's Home (plan 0073): their own Player Detail. Only the player role stays here; anyone else is sent to their own home.
 * The record comes from the session's account, never from the URL. Without one the page says so and the sidebar and Settings still work. Read only.
 */
export default async function PlayerHome() {
  const current = await session();
  if (current?.user.role !== "player") redirect("/");
  let detail: Detail | undefined, failure = "";
  try {
    const own = await getOwnPlayerDetail(await ghlConfig(), await db(), current.user);
    if (own.status === "ready") detail = own.detail;
  } catch (error) {
    failure = error instanceof GhlError ? error.message : "Your profile could not be loaded. Try again.";
    if (!(error instanceof GhlError)) console.error(JSON.stringify({ event: "player_home_page_failed" }));
  }
  if (detail) return <PlayerDetail detail={detail} now={Date.now()} audience="player" />;
  return (
    <div className="admin-grid">
      <div className="page-title"><h1>Home</h1></div>
      {failure ? <Alert tone="error">{failure}</Alert> : (
        <Card>
          <h2 className="section-title">Your profile is being set up</h2>
          <p>If you need anything in the meantime, contact the FutXPerform team using the details in your Welcome guide.</p>
        </Card>
      )}
    </div>
  );
}
