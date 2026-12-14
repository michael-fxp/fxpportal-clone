import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PlayerWizard } from "@/components/player-wizard";
import { homeRedirect, playerWizardInput, playerWizardSteps } from "@/lib/player-wizard";
import { readinessScore, showsReadiness } from "@/lib/readiness";
import { ReadinessHomeView, YouAreLiveView } from "@/components/readiness-home";
import { claimLive, readinessPlan } from "@/server/readiness";
import { onboardCountdown, onboardState } from "@/server/onboard-by";
import { ownPlayerPage, ownPlayerProfile } from "@/server/own-player-page";
import { PaymentScreenView } from "@/components/payment-screen";
import { session } from "@/server/auth";
import { claimYoureIn, paymentScreen } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { PaidHomeView } from "@/components/paid-home";
import { paidHome } from "@/server/paid-home";
import { playerIsLive, readLiveState } from "@/server/player-stage";
import { can } from "@/lib/permissions";
import { db } from "@/server/db";
import { safePlayerWindowAlert } from "@/server/player-windows";
import { DoubleWindowAlert } from "@/components/double-window-alert";
import { NotificationsBell } from "@/components/notifications";
import { canUseNotifications } from "@/server/notifications";
import { ReadOnlyNotice } from "@/components/read-only-notice";
import { readOnlyAccount } from "@/server/migrated-access";
import { readOnlyLine } from "@/lib/migrated-access";
import { pageHeld } from "@/server/app-gate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Home · FUTXPERFORM" };

/**
 * The player's Home is the step-by-step wizard (issue #143), inside the portal shell: the step list is at the top of the sidebar, and this page shows the selected step's content.
 * The steps come from the D1 statuses of the player's own registration, CV and video (the video link from the D1 contact copy first, GHL only without a copy); the record comes from the session's account, never from the URL (plan 0073).
 * Without a record, step 1 says the profile is being set up and the other steps stay locked.
 * Issue #227: a new-flow player whose steps are open sees the Window ready score on plain Home instead (`?step=` links still open the steps), and "You are live" once at 100.
 * Issue #229: once the profile is live (`profile_live_at`, or an old-flow player with every old step done), plain Home is the live Home (status, one thing today, tiles, network).
 * Issue #487: an old-flow player's live check is `playerIsLive`, the same as the nav, Market and Opportunities, so a migrated existing player lands on the live Home.
 * Issue #141: a Double Window player whose first window is done sees the window alert at the top of whichever Home shows. A failed read hides it.
 */
export default async function PlayerHome({ searchParams }: { searchParams: Promise<{ step?: string; tab?: string }> }) {
  // The old Home's Overview, Intake and Activity tabs are on My profile; a valid ?step= wins over an old ?tab=.
  const query = await searchParams, target = homeRedirect(query);
  if (target) redirect(target);
  // Issue #537 (PRD #535, decision 11): while a gate holds the pages the layout shows the gate, not this page, and Next.js still renders it into the payload: read nothing.
  if (await pageHeld()) return null;
  // Issue #502 decision 4 (QA fix): a Paused or Completed migrated player's steps (the CV and footage forms the unlock card used to link) are read-only: the notice replaces them.
  const viewer = await session(), readOnly = query.step && viewer && can(viewer.user, "player.self") ? await readOnlyAccount(await db(), viewer.user.id) : null;
  if (readOnly) return <ReadOnlyNotice title={query.step === "video" ? "Your highlight video" : query.step === "cv" ? "Your CV" : "Your profile"} line={readOnlyLine(readOnly)} />;
  const { detail, failure } = await ownPlayerPage();
  // The same steps as the sidebar's step list (getOwnPlayerSteps uses the same gate and statuses).
  const steps = playerWizardSteps(detail);
  // UI refresh: in the new flow, step 1 is the payment (its receipt, "You're in" or the second payment upload).
  const current = await session(), screen = !!current && can(current.user, "player.self") && steps[0]?.id === "onboarding" && detail?.journey?.tasks ? await paymentScreen(await flowDeps(), current.user).catch(() => null) : null;
  // Issue #181: the first Home load after the funds are received opens step 1 by itself, on "You're in" (once: the claim is a conditional write). It stays in step 1 after that.
  if (screen?.status === "funds_received" && current && await claimYoureIn(await flowDeps(), current.user.id).catch(() => false) && query.step !== "onboarding") redirect("/player/home?step=onboarding");
  // Issue #227: a new-flow player with open steps has a Window ready score. Plain Home shows it (a ?step= or old ?tab= still opens the wizard step); at 100 the first Home load
  // opens "You are live" once (conditional writes), over whatever Home shows.
  const readiness = !!current && can(current.user, "player.self") && !failure ? readinessScore(playerWizardInput(detail)) : null;
  const flow = readiness ? await flowDeps() : null, plan = readiness && current ? await readinessPlan(flow!.database, current.user.id) : null;
  // Issue #276: the paid player's countdown to the onboard-by date. A failed read shows no countdown.
  const countdown = readiness && current ? onboardCountdown(await onboardState(flow!.database, current.user.id, flow!.zone, Date.now()).catch(() => { console.error(JSON.stringify({ event: "onboard_state_failed" })); return null; })) : null;
  const live = readiness && current && await claimLive(flow!, current.user.id, readiness).catch(() => { console.error(JSON.stringify({ event: "profile_live_claim_failed" })); return false; });
  // Issue #229: the live Home on plain Home once the profile is live. A failed read keeps the Home it was (the readiness score or the wizard).
  const plain = !query.step && !query.tab && !!current && can(current.user, "player.self") && !failure;
  const liveNow = plain && current ? readiness
    ? !!(await readLiveState(flow!.database, current.user.id).catch(() => { console.error(JSON.stringify({ event: "live_state_failed" })); return null; }))?.liveAt
    : await playerIsLive((flow ?? await flowDeps()).database, current.user.id, steps) : false;
  const paid = liveNow && current ? await paidHome(flow ?? await flowDeps(), current.user, await ownPlayerProfile(), steps).catch(() => { console.error(JSON.stringify({ event: "paid_home_failed" })); return null; }) : null;
  // Screen 08: the live shell has no top bar, so the live Home leads with its own header row (logo, greeting, the bell).
  const bell = current && canUseNotifications(current.user) ? <NotificationsBell cardClassName="ds-player-menu" /> : undefined;
  const body = paid ? <PaidHomeView home={paid} header={{ actions: bell }} /> : showsReadiness(query, readiness)
    ? <ReadinessHomeView readiness={readiness} plan={plan} countdown={countdown} />
    : <PlayerWizard detail={detail} failure={failure} steps={steps} payment={screen ? <PaymentScreenView screen={screen} playerName={current?.user.name} embedded /> : undefined} />;
  const windows = current && can(current.user, "player.self") ? await safePlayerWindowAlert(await db(), current.user.id, Date.now()) : null;
  const home = windows ? <DoubleWindowAlert alert={windows}>{body}</DoubleWindowAlert> : body;
  return live ? <>{home}<YouAreLiveView plan={plan} /></> : home;
}
