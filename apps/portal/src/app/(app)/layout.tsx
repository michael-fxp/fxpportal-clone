import "../globals.css";
import { Suspense } from "react";
import { FullIconMap } from "@fxp/design-system";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { PortalShell } from "@/components/portal-shell";
import { PlayerPortalShell } from "@/components/player-portal-shell";
import { hubBadges, roleLabels } from "@/lib/hubs";
import type { Role } from "@/lib/hubs";
import { canDecide } from "@/lib/player-approvals";
import { COUNTS_PENDING, buildNav } from "@/lib/nav";
import { frameJourney } from "@/lib/journey-tracker";
import { db } from "@/server/db";
import { canUseNotifications } from "@/server/notifications";
import { isFundsReviewer } from "@/server/payment-flow";
import { lockNav, paymentGateSteps, usesPlayerShell } from "@/lib/player-wizard";
import { PaymentScreenView } from "@/components/payment-screen";
import { PlayerPaymentStep } from "@/components/player-payment-step";
import { UnpaidGate, UnpaidHomeView } from "@/components/unpaid-home";
import { portalPreviewBodies } from "@/components/portal-preview";
import { PREVIEW_PAY_HREF, portalPreviews } from "@/lib/portal-preview";
import { playerNav } from "@/lib/player-stage";
import { InboxLiveProvider } from "@/components/inbox-live";
import { can } from "@/lib/permissions";
import { appEnvironment } from "@/server/environment";
import { WebVitalsReporter } from "@/components/web-vitals-reporter";
import { markGate } from "@/server/server-timing";
import { appGate, playerLiveNow } from "@/server/app-gate";
import { accountCompleted } from "@/server/migrated-access";
import { contactsSection, countedNavSection, ghlSyncSection, identitySection, inboxSection, journeySection } from "@/server/shell-sections";
import { INVOICE_PLACEHOLDER, InvoiceSection, UpgradeSection } from "@/components/layout-sections";
import { SupportThreadGate } from "@/components/support-thread-gate";

export const dynamic = "force-dynamic";

/**
 * Signed-in frame: sidebar navigation for every page in this group.
 * Issue #537 (PRD #535, decision 3): only the session, the role and the redirect gates (`appGate`: `playerRedirect`, `paymentScreen`, `unpaidHome`) and the role reads that
 * decide which links the nav has run before the shell. Every count, badge, the journey, the prompts, the invoice prefill, the contacts and the GHL sync tag stream in, each in
 * its own Suspense with a fitted placeholder, and each runs the same per-request guard (`sectionUser`) itself.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const gate = await appGate();
  if (gate.kind === "redirect") redirect(gate.to);
  // Issue #605: a guardian with no usable child gets the not-found page (a cookie naming an unlinked child is sent to /parent by the gate first).
  if (gate.kind === "not_found") notFound();
  const { user, deps, screen, home, invoice, locked, messaging, guardian } = gate;
  // Issue #536: the session, role and redirect gates are done (the same point as before #537); the Worker reports this time as `gate` in the Server-Timing header (src/server/server-timing.ts).
  markGate();
  const playerShell = usesPlayerShell(user.role), player = can(user, "player.self");
  // Role reads that decide the nav's links, side by side, before the shell (they count in `total`, not `gate`). An old-flow player who is not migrated needs the wizard
  // steps for the live check (`playerLiveNow`: the D1 contact copy, GHL only without one): Payment tasks shows for funds reviewers only (issue #344: read from D1 for admins; a failed read hides it), and
  // a paid player's Market and Opportunities tabs show once the profile is live (issue #229).
  const [cookieStore, fundsReviewer, live, completed, environment] = await Promise.all([
    cookies(),
    !locked && !playerShell && can(user, "dashboard.admin") ? db().then(database => isFundsReviewer(database, user.id)).catch(() => false) : false,
    !locked && player ? playerLiveNow(user.id) : false,
    // Issue #793: a completed player has the live frame and the Opportunities tab (the locked preview) even when their profile never went live. A failed read hides only the tab.
    !locked && player ? db().then(database => accountCompleted(database, user.id)).catch(() => false) : false,
    playerShell ? null : appEnvironment(),
  ]);
  // Issue #272: the portal preview (`?preview=<area>`), built only from this unpaid Home's own values and the fictional sample module: no other read.
  const previews = home && screen && deps ? portalPreviewBodies(portalPreviews(home, screen, PREVIEW_PAY_HREF, { zone: deps.zone, nowMs: Date.now() })) : undefined;
  // Issue #364: Released's "Speak to the team" is the onboarding email before funds are confirmed. Issue #438: with `support_messaging` on it opens the team thread.
  const payment = screen ? <PlayerPaymentStep><PaymentScreenView screen={screen} embedded messaging={messaging} /></PlayerPaymentStep> : null;
  // Issue #176: after the payment, the compulsory invoice details screen in place of any page, until it is sent (no skip, no close). Its prefill streams.
  const held = payment ? home ? <UnpaidGate home={<UnpaidHomeView home={home} name={user.name} />} payment={payment} previews={previews} /> : payment
    : invoice ? <PlayerPaymentStep><Suspense fallback={INVOICE_PLACEHOLDER}><InvoiceSection /></Suspense></PlayerPaymentStep> : children;
  // Issue #438: with `support_messaging` on, the player's own team thread shows through the gate (by its path); every other page stays held.
  const body = messaging ? <SupportThreadGate gate={held}>{children}</SupportThreadGate> : held;
  // Issue #363: a One Window member's Two Window upgrade offer (never while a gate holds the pages), streamed.
  const page = !locked && player ? <><Suspense fallback={null}><UpgradeSection /></Suspense>{body}</> : body;
  // Issue #536: <WebVitalsReporter /> sends this page load's web-vitals for the 10 pages of PRD #535 (route, metric and value only).
  // Issue #171: players get their own mobile-first frame (no sidebar, breadcrumbs or search); staff keep the admin shell. Parents have their own page (/parent).
  // Issue #660: FullIconMap gives the shells' client icons the full map (the sign-in pages load only the core set).
  // Issue #266, #533: the Messages badge and the one shared inbox socket (InboxLiveProvider around the shell) take the streamed inbox facts; nothing while a gate holds the pages.
  const inbox = locked ? { live: false, unread: 0 } : inboxSection(playerShell ? "player" : "staff");
  if (playerShell) {
    // Issue #368: the one journey tracker, at the top of every player screen: the payment's parts while a gate holds the pages, else the player's own statuses (streamed).
    // Issue #181: the contacts card is part of the player frame, before payment (the gate) and after (streamed; a failure only hides it).
    const journey = locked ? { steps: paymentGateSteps(), tracker: frameJourney(screen ? "wizard" : "invoice", undefined, false) } : journeySection(live);
    const groups = locked ? lockNav(buildNav(user)) : playerNav(live, player ? { unread: 0 } : undefined, completed);
    return <FullIconMap><InboxLiveProvider inbox={inbox}><PlayerPortalShell journey={journey} identity={identitySection()} name={user.name} accountId={user.id} email={user.email ?? ""} groups={groups} notifications={canUseNotifications(user)} payment={locked} messaging={messaging} live={live || completed} contacts={contactsSection()} guardian={guardian ?? undefined}>{page}</PlayerPortalShell><WebVitalsReporter /></InboxLiveProvider></FullIconMap>;
  }
  const collapsed = cookieStore.get("fxp_sidebar")?.value === "1";
  const groups = locked ? lockNav(buildNav(user)) : buildNav({ ...user, fundsReviewer }, COUNTS_PENDING);
  const counted = locked ? undefined : countedNavSection(fundsReviewer);
  // Issue #329: on staging, every staff page shows a tag while GHL sync is on, so a tester sees that writes reach GHL (streamed).
  const ghlSync = environment === "staging" ? ghlSyncSection() : undefined;
  // Issue #698: the profile card shows an admin's Approver badge, or a staff member's hubs (Editor, CV & Profiles ...) after the role.
  const badges = [...(canDecide(user) ? ["Approver"] : []), ...hubBadges(user.role, user.hubs)];
  return <FullIconMap><InboxLiveProvider inbox={inbox}><PortalShell ghlSyncUntil={ghlSync} user={{ name: user.name, email: user.email, role: roleLabels[user.role as Role] ?? user.role, key: user.role, hubs: user.hubs, badges }} groups={groups} counted={counted} defaultCollapsed={collapsed} notifications={canUseNotifications(user)} steps={locked ? paymentGateSteps() : undefined}>{page}</PortalShell><WebVitalsReporter /></InboxLiveProvider></FullIconMap>;
}
