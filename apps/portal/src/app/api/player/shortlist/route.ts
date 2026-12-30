import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { resolveOwnContact } from "@/server/own-contact";
import { envValue } from "@/server/runtime-env";
import { playerShortlistRoute } from "@/server/shortlist-form";

/**
 * Issue #702: the signed-in player's Shortlist form. GET reads it (`open: false`, with the balance, until the player is paid in full); PUT saves the answers (D1 only). 404 while `shortlist_v1` is off.
 * The contact is the session's own (`resolveOwnContact`), never from the request.
 */
async function handle(request: Request) {
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
  return playerApi(request, async user => {
    const database = await db();
    return playerShortlistRoute(request, { database, zone, own: async () => resolveOwnContact(await ghlConfig(), database, user!) }, user);
  });
}
export const GET = handle;
export const PUT = handle;
