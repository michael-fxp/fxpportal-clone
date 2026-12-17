import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert } from "@fxp/design-system";
import { PlayerTeamThreadView } from "@/components/group-messages";
import { playerForPage } from "@/server/portal-page";
import { messagesV2Enabled } from "@/server/chat";
import { db } from "@/server/db";
import { playerMessages } from "@/server/messages";
import { guardianOf } from "@/lib/portal-context";
import { PLAYER_TEAM_NAME } from "@/lib/messages";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `${PLAYER_TEAM_NAME} · Messages · FUTXPERFORM` };

/** Issue #375: the player's own thread with the FXP team (issue #563: shown to the player as the FUTXPERFORM Team), live (messages_v2 on). With the switch off it is the Messages tab, as in #266. */
export default async function PlayerTeamThread() {
  const { player, guardian } = await playerForPage();
  const database = await db();
  if (!await messagesV2Enabled(database)) redirect("/player/messages");
  const data = await playerMessages(database, player.id, { groups: !guardian, guardianId: guardianOf(player) }).catch(() => { console.error(JSON.stringify({ event: "player_messages_page_failed" })); return null; });
  if (!data) return <div className="admin-grid"><h1 className="sr-only">{PLAYER_TEAM_NAME}</h1><Alert tone="error">Your messages could not be loaded. Try again.</Alert></div>;
  return <PlayerTeamThreadView initial={data} accountId={player.id} />;
}
