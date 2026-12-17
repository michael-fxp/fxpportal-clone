import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TwoPaneEmpty } from "@fxp/design-system";
import { canUseInbox } from "@/lib/messages";
import { appPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Messages · FUTXPERFORM" };

/**
 * Issue #266: the team's inbox, for admins and staff; others get the forbidden page. Issue #375: with messages_v2 on, groups too, and ?archived=1 for archived groups.
 * Issue #419: the list is in the shared two-pane layout; with nothing open, the conversation pane shows this short empty state (below 1024 px only the list shows).
 */
export default async function Messages() {
  if (!canUseInbox(await appPage())) redirect("/forbidden");
  return <TwoPaneEmpty title="No conversation open">Choose a player or a group from the list, or start one with New message.</TwoPaneEmpty>;
}
