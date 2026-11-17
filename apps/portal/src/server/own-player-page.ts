import { cache } from "react";
import { redirect } from "next/navigation";
import type { PlayerDetail } from "@/lib/player-detail";
import { session } from "./auth";
import { db } from "./db";
import { GhlError, ghlConfig } from "./ghl";
import { getOwnPlayerDetail } from "./player-detail";
import { playerWizardSteps } from "@/lib/player-wizard";
import type { WizardStep } from "@/lib/player-wizard";
import type { ApprovalStatus } from "@/lib/player-approvals";
import { cvSummary } from "./cv";
import { playerProfile } from "./ghl-copy";
import { isPortalOnly, ownContactId } from "./own-contact";
import { videoSummary } from "./videos";

/**
 * The signed-in player's own record for the wizard, Home and My profile (issue #143; plan 0073 before it). Anyone who is not a player goes to their own home.
 * Cached per request: the layout (the sidebar's step list) and the page read the record once.
 * `detail` is missing when the account has no record yet (the pages say the profile is being set up) or when it could not be read (`failure` says why). Read only.
 */
export const ownPlayerPage = cache(async (): Promise<{ detail?: PlayerDetail; failure: string }> => {
  const current = await session();
  if (current?.user.role !== "player") redirect("/");
  try {
    const own = await getOwnPlayerDetail(await ghlConfig(), await db(), current.user);
    return own.status === "ready" ? { detail: own.detail, failure: "" } : { failure: "" };
  } catch (error) {
    if (!(error instanceof GhlError)) console.error(JSON.stringify({ event: "player_home_page_failed" }));
    return { failure: error instanceof GhlError ? error.message : "Your profile could not be loaded. Try again." };
  }
});

/**
 * The signed-in player's wizard steps for the sidebar (issue #143), on every player page: the D1 status columns only (newest registration, CV and video), plus whether the
 * stored contact copy has a highlight video link (`playerProfile` reads D1 first). Not the full record of `ownPlayerPage`. Cached per request.
 * undefined for anyone who is not a player, or when the steps could not be read (the sidebar then shows no step list rather than wrong states).
 * Home and My profile read the full record; the wizard asks for a refresh if its steps differ from these (PlayerWizard).
 */
export const ownPlayerSteps = cache(async (): Promise<WizardStep[] | undefined> => {
  const current = await session();
  if (current?.user.role !== "player") return undefined;
  try {
    const database = await db(), contactId = await ownContactId(database, current.user.id);
    if (!contactId) return playerWizardSteps(undefined);
    const [submission, cv, video, profile] = await Promise.all([
      database.prepare("SELECT status FROM onboarding_submissions WHERE player_account_id = ? AND ghl_contact_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(current.user.id, contactId).first<{ status: ApprovalStatus }>(),
      cvSummary(database, contactId),
      videoSummary(database, contactId),
      isPortalOnly(contactId) ? undefined : playerProfile(await ghlConfig(), database, contactId),
    ]);
    return playerWizardSteps({ journey: { onboarding: submission?.status ?? null, video: video?.status ?? null }, cv, player: { videoUrl: profile?.player.videoUrl ?? null } });
  } catch {
    console.error(JSON.stringify({ event: "player_sidebar_steps_failed" }));
    return undefined;
  }
});
