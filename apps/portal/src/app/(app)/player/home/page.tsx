import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PlayerWizard } from "@/components/player-wizard";
import { PROFILE_TABS, wizardSteps } from "@/lib/player-wizard";
import { ownPlayerPage } from "@/server/own-player-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Home · FutXPerform" };

/**
 * The player's Home is the step-by-step wizard (issue #143), inside the portal shell: the shell holds the notifications bell and the My profile link.
 * The steps come from the D1 statuses of the player's own registration, CV and video; the record comes from the session's account, never from the URL (plan 0073).
 * Without a record, step 1 says the profile is being set up and the other steps stay locked.
 */
export default async function PlayerHome({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  // The old Home's Overview, Intake and Activity tabs are on My profile.
  const { tab } = await searchParams;
  if ((PROFILE_TABS as readonly string[]).includes(tab ?? "")) redirect(`/player/profile?tab=${tab}`);
  const { detail, failure } = await ownPlayerPage();
  const journey = detail?.journey;
  const steps = wizardSteps(detail
    ? { onboarding: journey?.onboarding ?? null, cv: detail.cv?.status ?? null, video: journey?.video ?? null, ghlVideo: !!detail.player.videoUrl }
    : { onboarding: "pending_review", cv: null, video: null });
  return <PlayerWizard detail={detail} failure={failure} steps={steps} />;
}
