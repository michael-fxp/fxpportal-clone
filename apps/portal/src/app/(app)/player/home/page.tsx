import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert, Avatar } from "@fxp/design-system";
import { PlayerWizard } from "@/components/player-wizard";
import { homeRedirect, playerWizardInput, playerWizardSteps } from "@/lib/player-wizard";
import { readinessScore, showsReadiness } from "@/lib/readiness";
import { ReadinessHomeView, YouAreLiveView } from "@/components/readiness-home";
import { claimLive, readinessPlan } from "@/server/readiness";
import { onboardCountdown, onboardState } from "@/server/onboard-by";
import { ownPlayerPage, ownPlayerProfile } from "@/server/own-player-page";
import { PaymentScreenView } from "@/components/payment-screen";
import { portalPlayer } from "@/server/portal-page";
import { claimYoureIn, paymentScreen } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { PaidHomeView } from "@/components/paid-home";
import { paidHome } from "@/server/paid-home";
import { onePayButton, readPayRest } from "@/server/pay-early";
import { ownShortlistCard, ownShortlistStep } from "@/server/shortlist-form";
import { ShortlistCards, ShortlistStep } from "@/components/shortlist-form-card";
import { playerIsLive, readLiveState, readMigratedLiveAt } from "@/server/player-stage";
import { db } from "@/server/db";
import { safePlayerWindowAlert } from "@/server/player-windows";
import { DoubleWindowAlert } from "@/components/double-window-alert";
import { NotificationsBell } from "@/components/notifications";
import { canUseNotifications } from "@/server/notifications";
import { ReadOnlyNotice } from "@/components/read-only-notice";
import { CompletedCv } from "@/components/completed-files";
import { CompletedVideo } from "@/components/player-video-board";
import { readPlayerVideo } from "@/server/videos";
import { accountCompleted, readOnlyAccount } from "@/server/migrated-access";
import { readOnlyLine } from "@/lib/migrated-access";
import { pageHeld, playerLiveNow } from "@/server/app-gate";
import { actorIdOf } from "@/lib/portal-context";
import { readWelcomeVideo } from "@/server/welcome-video";
import { readPlayerPhoto } from "@/server/player-photo";
import { cardWithCredit } from "@/lib/next-window";
import { ownReferral } from "@/server/referral-runtime";
import { ReferralCard } from "@/components/referral-card";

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
  // Issue #605: `player` is the player this request serves: the signed-in player, or the child a guardian acts for.
  // Issue #793: so are every completed player's, except step 1, the payment and its receipt (a migrated player has no payment step).
  const player = await portalPlayer(), completed = !!player && await accountCompleted(await db(), player.id);
  const paying = completed && query.step === "onboarding" && !(await readMigratedLiveAt(await db(), player.id));
  const readOnly = query.step && player && !paying ? await readOnlyAccount(await db(), player.id) : null;
  if (readOnly) {
    // Issue #793: a completed player still opens their own CV and video here, at whatever step they stopped, view and download only.
    const own = completed && (query.step === "cv" || query.step === "video") ? await ownPlayerPage() : null;
    return (
      <ReadOnlyNotice title={query.step === "video" ? "Your highlight video" : query.step === "cv" ? "Your CV" : "Your profile"} line={readOnlyLine(readOnly)}>
        {own && (!own.detail ? <Alert tone="error">{own.failure || "Your files could not be loaded. Try again."}</Alert>
          : query.step === "cv" ? <CompletedCv cv={own.detail.cv} oldLink={own.detail.player.cvUrl} />
          : <CompletedVideo video={await readPlayerVideo(await db(), own.detail.player.id, player!.id)} oldLink={own.detail.player.videoUrl} />)}
      </ReadOnlyNotice>
    );
  }
  const { detail, failure } = await ownPlayerPage();
  // The same steps as the sidebar's step list (getOwnPlayerSteps uses the same gate and statuses).
  const steps = playerWizardSteps(detail);
  // UI refresh: in the new flow, step 1 is the payment (its receipt, "You're in" or the second payment upload).
  const screen = !!player && steps[0]?.id === "onboarding" && detail?.journey?.tasks ? await paymentScreen(await flowDeps(), player).catch(() => null) : null;
  // Issue #181: the first Home load after the funds are received opens step 1 by itself, on "You're in" (once: the claim is a conditional write). It stays in step 1 after that.
  if (screen?.status === "funds_received" && player && !completed && await claimYoureIn(await flowDeps(), player.id).catch(() => false) && query.step !== "onboarding") redirect("/player/home?step=onboarding");
  // Issue #227: a new-flow player with open steps has a Window ready score. Plain Home shows it (a ?step= or old ?tab= still opens the wizard step); at 100 the first Home load
  // opens "You are live" once (conditional writes), over whatever Home shows.
  const readiness = !!player && !failure ? readinessScore(playerWizardInput(detail)) : null;
  const flow = readiness ? await flowDeps() : null, plan = readiness && player ? await readinessPlan(flow!.database, player.id) : null;
  // Issue #276: the paid player's countdown to the onboard-by date. A failed read shows no countdown.
  const countdown = readiness && player ? onboardCountdown(await onboardState(flow!.database, player.id, flow!.zone, Date.now()).catch(() => { console.error(JSON.stringify({ event: "onboard_state_failed" })); return null; })) : null;
  const live = readiness && player && !completed && await claimLive(flow!, player.id, readiness).catch(() => { console.error(JSON.stringify({ event: "profile_live_claim_failed" })); return false; });
  // Issue #229: the live Home on plain Home once the profile is live. A failed read keeps the Home it was (the readiness score or the wizard).
  const plain = !query.step && (!query.tab || completed) && !!player && !failure;
  // Issue #793: a completed player has this Home whether or not the profile went live; never the steps or the score, which ask for work the server refuses.
  const liveNow = plain && player ? completed || (readiness
    ? !!(await readLiveState(flow!.database, player.id).catch(() => { console.error(JSON.stringify({ event: "live_state_failed" })); return null; }))?.liveAt
    : await playerIsLive((flow ?? await flowDeps()).database, player.id, steps)) : false;
  const paid = liveNow && player ? await paidHome(flow ?? await flowDeps(), player, await ownPlayerProfile(), steps).catch(() => { console.error(JSON.stringify({ event: "paid_home_failed" })); return null; }) : null;
  if (completed && !paid && !paying) return <div className="admin-grid"><h1 className="sr-only">Home</h1><Alert tone="error">{failure || "Your Home could not be loaded. Try again."}</Alert></div>;
  // Screen 08: the live shell has no top bar, so the live Home leads with its own header row (logo, greeting, the bell).
  const bell = player && canUseNotifications(player) ? <NotificationsBell cardClassName="ds-player-menu" /> : undefined;
  // Issue #906: the player's own photo beside the greeting, else their initials.
  const avatar = paid && player ? <Avatar name={player.name} src={await readPlayerPhoto(await db(), player.id) ?? undefined} decorative /> : undefined;
  // Issue #761: the welcome video on whichever Home this is, closed or not for the person signed in (a guardian has their own).
  const welcomeVideo = player ? await readWelcomeVideo(await db(), actorIdOf(player)) : null;
  // The step list is Home on plain Home, and on every step for an old-flow player who is not live yet: the step list writes `?step=` into the address as it loads.
  const stepListHome = !!player && !readiness && (!query.step || !await playerLiveNow(player.id));
  // Issue #769: the Shortlist card is on every Home, so an approved video leads back to the form before the profile is live too.
  // Issue #824: the old flow (no readiness) has a Shortlist step too. Its steps are switched in the browser, so the step's content is read whichever step is asked for.
  const formPlayer = !paid && !completed ? player : null, shortlistStep = formPlayer && !readiness ? await ownShortlistStep(await flowDeps(), formPlayer.id) : null;
  const shortlist = !readiness ? (stepListHome && shortlistStep?.card) || null : formPlayer && showsReadiness(query, readiness)
    ? await ownShortlistCard(flow!, formPlayer.id).catch(() => { console.error(JSON.stringify({ event: "home_shortlist_failed" })); return null; }) : null;
  // Issue #762: the getting-ready Home offers to pay the rest of a split plan; the live Home reads it with its other blocks (`paidHome`).
  const rest = !paid && showsReadiness(query, readiness) ? await readPayRest(flow!.database, player!.id, { zone: flow!.zone, nowMs: Date.now() }) : null;
  const { payRest, shortlist: shown } = onePayButton(rest, shortlist);
  const shortlistCards = shown ? <ShortlistCards data={shown} /> : null;
  // Issues #795 and #796: the personal referral link and what it earned, under whichever plain Home this is. Null for a child under 18: nothing about it reaches their page.
  const referral = plain && player ? await ownReferral(player).catch(() => { console.error(JSON.stringify({ event: "home_referral_failed" })); return null; }) : null;
  // One price on Home: the next window card shows the referral card's.
  if (paid?.nextWindow) paid.nextWindow = cardWithCredit(paid.nextWindow, referral?.progress?.price);
  const body = paid ? <PaidHomeView home={paid} header={{ avatar, actions: bell }} welcomeVideo={welcomeVideo} /> : showsReadiness(query, readiness)
    ? <ReadinessHomeView readiness={readiness} plan={plan} countdown={countdown} welcomeVideo={welcomeVideo} shortlist={shortlistCards} payRest={payRest} />
    : <PlayerWizard key={player?.id} detail={detail} failure={failure} steps={paying ? steps.slice(0, 1) : steps} welcomeVideo={stepListHome ? welcomeVideo : null} shortlist={shortlistCards} shortlistStep={shortlistStep ? <ShortlistStep data={shortlistStep} /> : undefined} payment={screen ? <PaymentScreenView screen={screen} playerName={player?.name} embedded /> : undefined} />;
  const windows = player ? await safePlayerWindowAlert(await db(), player.id, Date.now()) : null;
  const content = <>{body}{referral && <ReferralCard link={referral.link} progress={referral.progress} playerName={player!.name} />}</>;
  const home = windows ? <DoubleWindowAlert alert={windows}>{content}</DoubleWindowAlert> : content;
  return live ? <>{home}<YouAreLiveView plan={plan} /></> : home;
}
