import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PortalShell } from "@/components/portal-shell";
import { PlayerPortalShell } from "@/components/player-portal-shell";
import { roleLabels } from "@/lib/hubs";
import type { Role } from "@/lib/hubs";
import { canDecide, canView } from "@/lib/player-approvals";
import { buildNav } from "@/lib/nav";
import { ownPlayerCountries, ownPlayerJourney, ownPlayerPosition, ownPlayerProfile } from "@/server/own-player-page";
import { frameJourney } from "@/lib/journey-tracker";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { canUseNotifications } from "@/server/notifications";
import { pendingApprovalCount } from "@/server/player-approvals";
import { isFundsReviewer, paymentScreen, playerRedirect } from "@/server/payment-flow";
import { openTaskCount } from "@/server/payment-tasks";
import { flowDeps } from "@/server/payment-flow-runtime";
import { lockNav, paymentGateSteps, usesPlayerShell } from "@/lib/player-wizard";
import { PaymentScreenView } from "@/components/payment-screen";
import { PlayerPaymentStep } from "@/components/player-payment-step";
import { UnpaidGate, UnpaidHomeView } from "@/components/unpaid-home";
import { unpaidHome } from "@/server/unpaid-home";
import { portalPreviewBodies } from "@/components/portal-preview";
import { PREVIEW_PAY_HREF, portalPreviews } from "@/lib/portal-preview";
import { InvoiceDetailsScreen } from "@/components/invoice-details-screen";
import { invoicePrefill } from "@/server/invoice-details";
import { ghlConfig } from "@/server/ghl";
import { INVOICE_DETAILS_GATE } from "@/lib/invoice";
import { ownContacts } from "@/server/own-contacts";
import { invoicingOn } from "@/server/zoho-books";
import { playerNav } from "@/lib/player-stage";
import { playerIsLive } from "@/server/player-stage";
import { canUseInbox } from "@/lib/messages";
import { playerUnread, staffUnread } from "@/server/messages";
import { messagesV2Enabled } from "@/server/chat";
import { InboxLiveProvider } from "@/components/inbox-live";
import { can } from "@/lib/permissions";
import { appEnvironment } from "@/server/environment";
import { readGhlSync } from "@/server/ghl-sync";
import { upgradePrompt } from "@/server/upgrade-offers";
import { UpgradeOfferPrompt } from "@/components/upgrade-offer-prompt";
import { WebVitalsReporter } from "@/components/web-vitals-reporter";
import { markGate } from "@/server/server-timing";

export const dynamic = "force-dynamic";

/** Signed-in frame: sidebar navigation for every page in this group. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const current = await session({ allowParent: true, allowPartner: true });
  if (!current?.user || current.user.status === "disabled") redirect("/login");
  // Plan 0109: a parent's only page is /parent (read only).
  if (can(current.user, "parent.self")) redirect("/parent");
  // Issue #268: a placement partner's pages are under /partner only.
  if (can(current.user, "partner.self")) redirect("/partner");
  if (current.user.mustChangePassword) redirect("/change-password");
  // Plan 0108, UI refresh: a new-flow player who has not accepted the terms, or who has not paid, sees the unpaid Home (issue #179) and the payment as step 1 inside the portal, in place of any page here;
  // the other steps, My profile and Settings are locked until the payment is sent.
  const gate = await playerRedirect(await db(), current.user);
  const deps = gate === "/player/payment" ? await flowDeps() : null, screen = deps ? await paymentScreen(deps, current.user) : null;
  // Issue #179: before the payment, Home shows what the journey unlocks (issue #234: the spot held to the offer deadline of this `screen`, the video, four locked tiles, the market line and days to the window; the payment as the main button); the payment wizard opens at ?step=onboarding.
  const home = deps && screen ? await unpaidHome(deps, current.user, await ownPlayerProfile(), screen).catch(() => null) : null;
  // Issue #176: after the payment, the compulsory invoice details screen, in place of any page, until it is sent (no skip, no close).
  const invoice = gate === INVOICE_DETAILS_GATE ? await invoicePrefill(await db(), current.user.id, ghlConfig) : null;
  // Issue #285: its copy follows the ZOHO_BOOKS_ENABLED switch (unset or unreadable is off).
  const invoicing = invoice ? await invoicingOn() : false;
  const locked = !!screen || !!invoice;
  // Issue #536: the session, role and redirect gates are done; the Worker reports this time as `gate` in the Server-Timing header (src/server/server-timing.ts).
  markGate();
  const { user } = current, collapsed = (await cookies()).get("fxp_sidebar")?.value === "1";
  // The approvals badge is the admins' work queue: it is not counted for closers, who can open the queue read only (plan 0053).
  const pendingApprovals = canView(user) ? await pendingApprovalCount(await db()) : undefined;
  // A player's wizard steps go at the top of the sidebar (issue #143): the same gate and statuses as Home (`getOwnPlayerSteps`); D1 contact copy first, GHL only without a copy. A shared layout is not re-rendered on in-app navigation,
  // so Home compares its own fresh steps with these and refreshes when they differ (PlayerWizard).
  const journey = !locked && can(user, "player.self") ? await ownPlayerJourney() : undefined;
  const steps = locked ? paymentGateSteps() : journey?.steps;
  // Issue #229: a paid player's tabs are Home and Me until the profile is live (new flow: `profile_live_at`; old flow: every old step done), then Home, Market, Opportunities and Me.
  const live = !locked && can(user, "player.self") ? await playerIsLive(await db(), user.id, steps) : false;
  // Issue #266: the Messages badge. A player's unread messages and announcements; for admins and staff, the team's unread threads. A failed count shows no badge.
  const unread = (read: () => Promise<number>) => read().catch(() => { console.error(JSON.stringify({ event: "messages_unread_failed" })); return 0; });
  // Issue #375: with messages_v2 on, the counts include group chats. Issue #533: one shared inbox socket per page (InboxLiveProvider around the shell) moves the badge and the
  // staff list from its events, with no server refresh.
  const liveMessages = !locked && (canUseInbox(user) || can(user, "player.self")) ? await messagesV2Enabled(await db()) : false;
  const unreadMessages = !locked && canUseInbox(user) ? await unread(async () => staffUnread(await db(), { groups: liveMessages })) : undefined;
  const playerMessages = !locked && can(user, "player.self") ? { unread: await unread(async () => playerUnread(await db(), user.id, { groups: liveMessages })) } : undefined;
  // Issue #344: Payment tasks shows for funds reviewers only (the setting is read from D1 for admins), with the open task count as its badge. A failed read hides both.
  const fundsReviewer = !locked && can(user, "dashboard.admin") ? await isFundsReviewer(await db(), user.id).catch(() => false) : false;
  const paymentTasks = fundsReviewer ? await openTaskCount(await db()) : undefined;
  const groups = locked ? lockNav(buildNav(user, { pendingApprovals })) : can(user, "player.self") ? playerNav(live, playerMessages) : buildNav({ ...user, fundsReviewer }, { pendingApprovals, unreadMessages, paymentTasks });
  // Issue #364: Released's "Speak to the team" is the onboarding email before funds are confirmed (the payment gate holds every page, Messages too).
  const payment = screen ? <PlayerPaymentStep><PaymentScreenView screen={screen} embedded /></PlayerPaymentStep> : null;
  // Issue #272: the portal preview (`?preview=<area>`), built only from this unpaid Home's own values and the fictional sample module: no other read.
  const previews = home && screen && deps ? portalPreviewBodies(portalPreviews(home, screen, PREVIEW_PAY_HREF, { zone: deps.zone, nowMs: Date.now() })) : undefined;
  const body = payment ? home ? <UnpaidGate home={<UnpaidHomeView home={home} name={user.name} />} payment={payment} previews={previews} /> : payment
    : invoice ? <PlayerPaymentStep><InvoiceDetailsScreen prefill={invoice} invoicing={invoicing} /></PlayerPaymentStep> : children;
  // Issue #363: a One Window member's Two Window upgrade offer, for 3 days from the delivery of the final video: a banner with a countdown, and a pop-up once (never while a gate
  // holds the pages: `locked`). A failure shows nothing.
  const upgrade = !locked && can(user, "player.self") ? await upgradePrompt(await db(), user.id, Date.now()) : null;
  const page = upgrade ? <><UpgradeOfferPrompt price={upgrade.price} closesAt={upgrade.closesAt} popup={upgrade.popup} />{body}</> : body;
  // Issue #536: <WebVitalsReporter /> sends this page load's web-vitals for the 10 pages of PRD #535 (route, metric and value only).
  // Issue #171: players get their own mobile-first frame (no sidebar, breadcrumbs or search); staff keep the admin shell. Parents have their own page (/parent).
  // Issue #181: the contacts card is part of the player frame, so it shows on every player screen, before payment (the gate) and after. Issue #364: the closer before funds are
  // confirmed, the onboarding email after. A failure only hides it.
  if (usesPlayerShell(user.role)) {
    const contacts = await ownContacts(await db(), user).catch(() => { console.error(JSON.stringify({ event: "player_contacts_failed" })); return null; });
    // Issue #368: the one journey tracker, at the top of every player screen: the payment's parts while a gate holds the pages, else the player's own statuses.
    const tracker = frameJourney(screen ? "wizard" : invoice ? "invoice" : null, journey, live);
    return <InboxLiveProvider live={liveMessages} unread={playerMessages?.unread ?? 0}><PlayerPortalShell tracker={tracker} name={user.name} countries={await ownPlayerCountries()} position={await ownPlayerPosition()} accountId={user.id} email={user.email ?? ""} groups={groups} notifications={canUseNotifications(user)} steps={steps} payment={locked} live={live} contacts={contacts}>{page}</PlayerPortalShell><WebVitalsReporter /></InboxLiveProvider>;
  }
  // Issue #329: on staging, every staff page shows a tag while GHL sync is on, so a tester sees that writes reach GHL. A failed read shows no tag (it counts as off).
  const ghlSync = (await appEnvironment()) === "staging" ? await (async () => (await readGhlSync(await db(), Date.now())).state)().catch(() => ({ on: false as const })) : undefined;
  return <InboxLiveProvider live={liveMessages} unread={unreadMessages ?? 0}><PortalShell ghlSyncUntil={ghlSync?.on ? ghlSync.until : undefined} user={{ name: user.name, email: user.email, role: roleLabels[user.role as Role] ?? user.role, key: user.role, hubs: user.hubs, badges: canDecide(user) ? ["Approver"] : [] }} groups={groups} defaultCollapsed={collapsed} notifications={canUseNotifications(user)} steps={steps}>{body}</PortalShell><WebVitalsReporter /></InboxLiveProvider>;
}
