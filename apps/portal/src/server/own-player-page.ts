import { redirect } from "next/navigation";
import type { PlayerDetail } from "@/lib/player-detail";
import { session } from "./auth";
import { db } from "./db";
import { GhlError, ghlConfig } from "./ghl";
import { getOwnPlayerDetail } from "./player-detail";

/**
 * The signed-in player's own record for the wizard, Home and My profile (issue #143; plan 0073 before it). Anyone who is not a player goes to their own home.
 * `detail` is missing when the account has no record yet (the pages say the profile is being set up) or when it could not be read (`failure` says why). Read only.
 */
export async function ownPlayerPage(): Promise<{ detail?: PlayerDetail; failure: string }> {
  const current = await session();
  if (current?.user.role !== "player") redirect("/");
  try {
    const own = await getOwnPlayerDetail(await ghlConfig(), await db(), current.user);
    return own.status === "ready" ? { detail: own.detail, failure: "" } : { failure: "" };
  } catch (error) {
    if (!(error instanceof GhlError)) console.error(JSON.stringify({ event: "player_home_page_failed" }));
    return { failure: error instanceof GhlError ? error.message : "Your profile could not be loaded. Try again." };
  }
}
