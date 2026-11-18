import { cache } from "react";
import { redirect } from "next/navigation";
import type { PlayerDetail } from "@/lib/player-detail";
import { session } from "./auth";
import { db } from "./db";
import { GhlError, ghlConfig } from "./ghl";
import { getOwnPlayerDetail, getOwnPlayerSteps } from "./player-detail";
import type { WizardStep } from "@/lib/player-wizard";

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

/**
 * The signed-in player's wizard steps for the sidebar (issue #143), on every player page: `getOwnPlayerSteps` (the same gate and status columns as Home, not the full record).
 * Cached per request. undefined for anyone who is not a player, or when the steps could not be read (the sidebar then shows no step list rather than wrong states).
 */
export const ownPlayerSteps = cache(async (): Promise<WizardStep[] | undefined> => {
  const current = await session();
  if (current?.user.role !== "player") return undefined;
  try {
    return await getOwnPlayerSteps(await ghlConfig(), await db(), current.user);
  } catch {
    console.error(JSON.stringify({ event: "player_sidebar_steps_failed" }));
    return undefined;
  }
});
