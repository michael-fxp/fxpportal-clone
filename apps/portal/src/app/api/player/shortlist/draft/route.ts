import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { ownContactFromD1, resolveOwnContact } from "@/server/own-contact";
import { envValue } from "@/server/runtime-env";
import { playerShortlistDraftRoute } from "@/server/shortlist-form";

/**
 * Issue #769: the automatic save of the signed-in player's unfinished Shortlist answers (D1 only). The contact is the session's own, never from the request: D1 tells without a
 * GHL call (`ownContactFromD1`), and only when it cannot is the contact resolved as the form's page does.
 */
export async function PUT(request: Request) {
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
  return playerApi(request, async user => {
    const database = await db();
    return playerShortlistDraftRoute(request, {
      database, zone, own: async () => {
        const fast = await ownContactFromD1(database, user!);
        if (fast.status !== "undecided") return fast.status === "owned" ? fast.contactId : null;
        const own = await resolveOwnContact(await ghlConfig(), database, user!);
        return own.status === "ready" ? own.contactId : null;
      },
    }, user);
  });
}
