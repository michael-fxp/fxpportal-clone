import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert } from "@fxp/design-system";
import { PlayerTeamThreadView } from "@/components/group-messages";
import { playerForPage } from "@/server/portal-page";
import { appGate, threadHeld } from "@/server/app-gate";
import { messagesV2Enabled } from "@/server/chat";
import { db } from "@/server/db";
import { playerMessages } from "@/server/messages";
import { supportMessagingEnabled } from "@/server/support-messaging";
import { guardianOf } from "@/lib/portal-context";
import { PLAYER_TEAM_NAME } from "@/lib/messages";
import { PAY_HREF } from "@/lib/payment-target";
import { supportContextOf, teamThreadSends, threadStart } from "@/lib/support-target";
import { nextWindowStart } from "@/server/next-window";
import { ownReferralPrice } from "@/server/referral-runtime";
import { ownPlayerProfile } from "@/server/own-player-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `${PLAYER_TEAM_NAME} · Messages · FUTXPERFORM` };

/**
 * Issue #375: the player's own thread with the FXP team (issue #563: shown to the player as the FUTXPERFORM Team), live (messages_v2 on). With the switch off it is the Messages tab, as in #266.
 * Issue #438 (`support_messaging` on): the page is where every "Message the team" link lands, with messages_v2 on or off (off: no socket, the 30-second reload). `?from=<screen>`
 * prefills one editable sentence and the first message stores the screen for the team. While the payment gate holds the pages it is the one page shown, with only this thread and a
 * way back to the payment (the layout lets it through by its path; any other page, the groups and the announcements stay held).
 * Issue #794: a completed player's next window button lands here with a message that holds their details; nothing is sent until they send it.
 * Issue #605: a guardian reads and writes the child's thread (no groups, which are player-only); the target is the child, the actor the guardian.
 */
export default async function PlayerTeamThread({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Issue #537: while a gate holds the pages and the setting is off, the layout shows the gate, not this page, and Next.js still renders it into the payload: read nothing.
  if (await threadHeld()) return null;
  const { player, guardian } = await playerForPage();
  const database = await db(), [live, support] = await Promise.all([messagesV2Enabled(database), supportMessagingEnabled(database)]);
  const from = supportContextOf((await searchParams).from);
  const elsewhere = teamThreadSends(live, support, from);
  if (elsewhere) redirect(elsewhere);
  const start = from === "next-window" ? await nextWindowStart(database, player, (await ownPlayerProfile()).positions, await ownReferralPrice(player)) : null;
  const gate = await appGate(), held = gate.kind === "open" && gate.locked ? gate : null;
  const data = await playerMessages(database, player.id, { groups: live && !guardian, guardianId: guardianOf(player) }).catch(() => { console.error(JSON.stringify({ event: "player_messages_page_failed" })); return null; });
  if (!data) return <div className="admin-grid"><h1 className="sr-only">{PLAYER_TEAM_NAME}</h1><Alert tone="error">Your messages could not be loaded. Try again.</Alert></div>;
  const { context, prefill } = threadStart(from, support, start?.prefill || null);
  // Issue #537: while held, the payload carries the thread only: no announcements.
  return <PlayerTeamThreadView initial={held ? { messages: data.messages, unread: data.unread, staffReadAt: data.staffReadAt } : data} accountId={player.id} live={live} context={context} prefill={prefill} note={start?.note}
    back={held ? held.invoice ? { href: "/player/home", label: "Back to your invoice details" } : { href: PAY_HREF, label: "Back to payment" } : null} />;
}
