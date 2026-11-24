import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PlayerWizard } from "@/components/player-wizard";
import { homeRedirect, playerWizardSteps } from "@/lib/player-wizard";
import { ownPlayerPage } from "@/server/own-player-page";
import { PaymentScreenView } from "@/components/payment-screen";
import { session } from "@/server/auth";
import { claimYoureIn, paymentScreen } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Home · FUTXPERFORM" };

/**
 * The player's Home is the step-by-step wizard (issue #143), inside the portal shell: the step list is at the top of the sidebar, and this page shows the selected step's content.
 * The steps come from the D1 statuses of the player's own registration, CV and video (the video link from the D1 contact copy first, GHL only without a copy); the record comes from the session's account, never from the URL (plan 0073).
 * Without a record, step 1 says the profile is being set up and the other steps stay locked.
 */
export default async function PlayerHome({ searchParams }: { searchParams: Promise<{ step?: string; tab?: string }> }) {
  // The old Home's Overview, Intake and Activity tabs are on My profile; a valid ?step= wins over an old ?tab=.
  const query = await searchParams, target = homeRedirect(query);
  if (target) redirect(target);
  const { detail, failure } = await ownPlayerPage();
  // The same steps as the sidebar's step list (getOwnPlayerSteps uses the same gate and statuses).
  const steps = playerWizardSteps(detail);
  // UI refresh: in the new flow, step 1 is the payment (its receipt, "You're in" or the second payment upload).
  const current = await session(), screen = current?.user.role === "player" && steps[0]?.id === "onboarding" && detail?.journey?.tasks ? await paymentScreen(await flowDeps(), current.user).catch(() => null) : null;
  // Issue #181: the first Home load after the funds are received opens step 1 by itself, on "You're in" (once: the claim is a conditional write). It stays in step 1 after that.
  if (screen?.status === "funds_received" && current && await claimYoureIn(await flowDeps(), current.user.id).catch(() => false) && query.step !== "onboarding") redirect("/player/home?step=onboarding");
  return <PlayerWizard detail={detail} failure={failure} steps={steps} payment={screen ? <PaymentScreenView screen={screen} playerName={current?.user.name} embedded /> : undefined} />;
}
