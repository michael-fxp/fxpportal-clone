"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { Avatar, ConfirmProvider, Icon, JourneyTracker, PlayerContactsCard, PlayerShell, PlayerTabBar, Skeleton, ToastProvider } from "@fxp/design-system";
import type { JourneyStep, JourneySubStep, PlayerContact, PlayerCountry, PlayerPosition, PlayerTab, SidebarGroupData } from "@fxp/design-system";
import { NotificationsBell } from "./notifications";
import { useInboxUnread } from "./inbox-live";
import { NavLink } from "./nav-link";
import { withMessagesBadge } from "@/lib/inbox-live";
import { PLAYER_MESSAGES } from "@/lib/player-stage";
import { FOCUS_STEP_KEY, PLAYER_HOME, STEPS_PENDING, SidebarStepsContext, focusHeading, sidebarStepTarget } from "./player-sidebar-steps";
import { stepFromQuery } from "@/lib/player-wizard";
import type { WizardStep, WizardStepId } from "@/lib/player-wizard";
import { FootageDraftOwner } from "@/lib/footage-draft";
import { journeyTracker, withLive } from "@/lib/journey-tracker";
import type { JourneyInput, TrackerLive } from "@/lib/journey-tracker";
import { JourneyLiveContext } from "./journey-live";
import type { JourneyPublish } from "./journey-live";
import { CONTACTS_AFTER_FUNDS, CONTACTS_AFTER_FUNDS_MESSAGING, CONTACTS_TEAM_ROW } from "@/lib/player-contacts";
import { supportTarget } from "@/lib/support-target";
import type { OwnContacts } from "@/server/own-contacts";
import { StreamedSection, useStreamed } from "./streamed";
import type { Streamed } from "./streamed";
import { GuardianFrameBanner } from "./guardian-frame";
import type { GuardianBannerFrame } from "./guardian-frame";

/** Issue #537: what the layout streams for the player frame: the wizard steps and the journey tracker's input (one read), and the identity's flags and position. */
export type PlayerJourneyFrame = { steps?: readonly WizardStep[]; tracker: JourneyInput | null };
export type PlayerIdentityFrame = { countries: readonly PlayerCountry[]; position?: PlayerPosition };
/** Fitted placeholders (PRD #535, decision 4): the tracker card and the folded contacts card, each at its real height. */
const TRACKER_PLACEHOLDER = <Skeleton height={76} label="Loading your journey" />;
const CONTACTS_PLACEHOLDER = <Skeleton height={76} />;

/**
 * The contacts card's rows (issue #181, issue #364). Before funds are confirmed: the closer (photo or drawn avatar, name, an email button), or the onboarding email when there is
 * no closer to email. After: no rows (the card shows only `playerContactsMessage`). Null contacts (not a player, or none): no card.
 */
export function playerContactRows(contacts: OwnContacts | null | undefined): PlayerContact[] {
  if (!contacts || contacts.fundsConfirmed) return [];
  const rows: PlayerContact[] = [];
  if (contacts.closer) {
    const closer = contacts.closer;
    rows.push({ key: "closer", role: "Your closer", name: closer.name, href: closer.href, actionLabel: "Email", actionIcon: "mail",
      avatar: <Avatar name={closer.name} src={closer.image ?? undefined} seed={closer.image ? undefined : closer.id} decorative /> });
  }
  // Issue #438: with `support_messaging` on, the team row opens the player's team thread; the closer's own email above stays (a person, not the support address).
  const team = supportTarget("player", "before-funds", contacts.messaging, "contacts-card");
  if (team.kind === "thread") rows.push({ key: "support", ...CONTACTS_TEAM_ROW, icon: "messages", href: team.href, actionIcon: "messages" });
  else if (contacts.support) rows.push({ key: "support", role: "Questions", name: contacts.support.email, icon: "mail", href: contacts.support.href, actionLabel: "Email", actionIcon: "mail" });
  return rows;
}

/** Issue #364: after funds are confirmed, the card's only text, with the onboarding address as a mailto: link. Issue #438: with `support_messaging` on, "Message the team" links to the team thread. */
export function playerContactsMessage(contacts: OwnContacts | null | undefined): ReactNode {
  if (!contacts?.fundsConfirmed) return null;
  const team = supportTarget("player", "funds-confirmed", contacts.messaging, "contacts-card");
  if (team.kind === "thread") return <>{CONTACTS_AFTER_FUNDS_MESSAGING.before}<a href={team.href}>{CONTACTS_AFTER_FUNDS_MESSAGING.link}</a>{CONTACTS_AFTER_FUNDS_MESSAGING.after}</>;
  return <>{CONTACTS_AFTER_FUNDS.before}<a href={`mailto:${CONTACTS_AFTER_FUNDS.email}`}>{CONTACTS_AFTER_FUNDS.email}</a>{CONTACTS_AFTER_FUNDS.after}</>;
}

/**
 * Issue #368: the tracker's steps and sub-steps from the journey and what the page on screen published. A step or sub-step with a wizard step is a button that opens it (`onSelect`);
 * Live and the payment's parts are not. The DS component shows a button only on a done, current or verifying step, so greyed-out steps stay plain text.
 */
export function trackerProps(journey: JourneyInput, live: TrackerLive, open: readonly WizardStep[] | undefined, onSelect: (id: WizardStepId) => void): { steps: JourneyStep[]; subSteps: JourneySubStep[] } {
  const { steps, subSteps } = journeyTracker(withLive(journey, live));
  // Only a wizard step the player has (an old-flow player has no Welcome or Your details step) and that is not locked.
  const go = (target?: WizardStepId) => target && open?.some(step => step.id === target && step.state !== "locked") ? { onSelect: () => onSelect(target) } : {};
  return { steps: steps.map(({ target, ...step }) => ({ ...step, ...go(target) })), subSteps: subSteps.map(({ target, ...sub }) => ({ ...sub, ...go(target) })) };
}

/** My profile: its own header is the same PlayerIdentity (avatar, name, flags, position), so the shell hides its identity there. */
const PLAYER_PROFILE = "/player/profile";
const PLAYER_MARKET = "/player/market";

/**
 * Screens 07 to 12: the live frame (`PlayerShell live`: no centred top bar, journey tracker or hero; Home draws its own header row) once the profile is live, except on a step
 * screen (Home with `?step=` or an old `?tab=`, or compact) and under the payment gate, which keep the onboarding chrome.
 */
export function isLiveFrame({ live, payment, compact, pathname, step, tab }: { live: boolean; payment: boolean; compact: boolean; pathname: string; step?: string | null; tab?: string | null }): boolean {
  return live && !payment && !compact && !(pathname === PLAYER_HOME && (!!step || !!tab));
}
/**
 * Screens 01 to 06: the lean onboarding frame (`PlayerShell lean`) on Home before the profile is live: the unpaid Home (Accepted), the payment gate (Payment, Released,
 * Invoice details), the readiness score and every step screen (`?step=`). Each leads with its own header, countdown or step bar, so the centred top bar, the journey tracker and
 * the hero go. Other pre-live pages (Me, Messages) keep the onboarding chrome.
 */
export function isLeanFrame({ liveFrame, payment, pathname }: { liveFrame: boolean; payment: boolean; pathname: string }): boolean {
  return liveFrame || payment || pathname === PLAYER_HOME;
}
/**
 * Where the contacts card shows: above the page on a screen with the onboarding chrome; at the end of the page in the lean onboarding frame (screens 01 to 06), so the screen's
 * own header and pinned action stay above the fold; in the live frame only on Me, at the end of the page.
 */
export function showsContacts(has: boolean, liveFrame: boolean, pathname: string): boolean {
  return has && (!liveFrame || pathname === PLAYER_PROFILE);
}

/**
 * Issue #563: the Messages pages (the list and each conversation) keep the top bar in the live frame: the round logo to Home and the bell. A conversation (any page under
 * the list) puts "< All messages" on its left. Issue #438: not while a gate holds the pages and `support_messaging` is on (the held player has the one thread, and "Back to payment" in it).
 */
export const isMessagesPage = (pathname: string) => pathname === PLAYER_MESSAGES || pathname.startsWith(`${PLAYER_MESSAGES}/`);
export const isConversationPage = (pathname: string) => pathname.startsWith(`${PLAYER_MESSAGES}/`);

/** The player's pages (the tab island): every open page in the navigation (Home first), never a locked one. The profile tab is labelled "Me". */
export function playerMenuPages(groups: readonly SidebarGroupData[]): { label: string; href: string }[] {
  const pages = groups.flatMap(group => group.items).filter(item => item.href && !item.disabled).map(item => ({ label: item.href === PLAYER_PROFILE ? "Me" : item.label, href: item.href! }));
  return pages.some(page => page.href === PLAYER_HOME) ? pages : [{ label: "Home", href: PLAYER_HOME }, ...pages];
}
/** The bottom tab bar: Home and every open page with its icon, the page on screen marked current (issue #171). */
export function playerTabs(groups: readonly SidebarGroupData[], pathname: string): PlayerTab[] {
  const items = new Map(groups.flatMap(group => group.items).map(item => [item.href, item]));
  return playerMenuPages(groups).map(page => {
    const item = items.get(page.href), badge = typeof item?.badge === "number" && item.badge > 0 ? item.badge : undefined;
    // Issue #266: an unread count (Messages) rides on the tab; tabs without one stay as they were.
    return { ...page, icon: page.href === PLAYER_HOME ? "home" : item?.icon ?? "dashboard", current: pathname === page.href || pathname.startsWith(`${page.href}/`), ...(badge ? { badge } : {}) };
  });
}
/**
 * The player's own portal frame (issue #171), in place of the staff `PortalShell`: no sidebar, breadcrumbs, "Go to page" search or role label.
 * Issue #368: the one journey tracker at the top of every screen (its done, current and verifying steps and its sub-steps open their wizard step), then the identity
 * (the trading card face on Home, issue #384; the PlayerIdentity row on a step screen) where the page has no header of its own.
 * The logo in the centre of the top bar, the bell on the right; the pages in the tab island. No account menu: its pages are the tabs, and Sign out is on Settings (SignOutCard).
 * Screens 07 to 12 (`live`, issue #229): the live frame drops the top bar, tracker and hero (`PlayerShell live`); Contacts sits at the end of Me.
 * Screens 01 to 06 (`isLeanFrame`): before the profile is live, Home and the payment gate drop them too (`PlayerShell lean`); Contacts sits at the end of the page.
 * Compact (a step screen) when the page was opened on a `?step=` or the player picked a step here. Home's wizard writes `?step=` into the address on load,
 * so the address alone cannot tell Home from a step screen; the choice is kept in state and follows client navigation without a reload.
 * Issue #537: the tabs, the top bar and the page paint first; the journey (the tracker and the steps), the identity, the contacts and the Messages count stream in.
 */
export function PlayerPortalShell({ name, accountId, email, identity, groups, notifications, journey, payment = false, messaging = false, live = false, contacts, guardian, children }: { name: string; accountId: string; email: string;
  /** The identity's flags and position (issue #171), streamed. */
  identity?: Streamed<PlayerIdentityFrame>; groups: readonly SidebarGroupData[]; notifications: boolean;
  /** Issue #143 and #368: the wizard steps and the journey tracker's input (tracker null: no tracker), streamed. */
  journey?: Streamed<PlayerJourneyFrame>;
  /** The payment step (the gate before the payment is sent: terms, the payment wizard, proof sent): no hero; the tracker shows the payment's parts. */
  payment?: boolean;
  /** Issue #438: `support_messaging` is on while a gate holds the pages, so the held player has the one team thread (with "Back to payment" in it) and no "< All messages". */
  messaging?: boolean;
  /** Issue #229: the profile is live, so plain Home is the live Home (its own greeting and status): no hero there. */
  live?: boolean;
  /** Issue #181, #364: the contacts card (the closer before funds are confirmed, the onboarding email after), loaded by the layout; part of the frame, not of the page's blocks. */
  contacts?: Streamed<OwnContacts | null>;
  /** Issue #605: a guardian acts for this player (the player's name and id above are the child's): the banner, with the child switcher for two or more linked children. */
  guardian?: GuardianBannerFrame; children: ReactNode }) {
  const pathname = usePathname(), params = useSearchParams(), router = useRouter();
  const frame = useStreamed<PlayerJourneyFrame | undefined>(journey), steps = frame.value?.steps;
  const who = useStreamed<PlayerIdentityFrame | undefined>(identity), countries = who.value?.countries, position = who.value?.position;
  const step = pathname === PLAYER_HOME ? params.get("step") : null;
  const [stepped, setStepped] = useState(() => step !== null);
  const lastStep = useRef(step);
  useEffect(() => {
    // Leaving Home or returning to plain Home (the Home tab or Back): not compact. Another step on Home (the wizard's Continue): compact.
    if (pathname !== PLAYER_HOME || step === null) setStepped(false);
    else if (lastStep.current !== null && lastStep.current !== step) setStepped(true);
    lastStep.current = step;
  }, [pathname, step]);
  const compact = pathname === PLAYER_HOME && stepped;
  const selected = steps && pathname === PLAYER_HOME ? stepFromQuery({ step: params.get("step"), tab: params.get("tab") }, steps) : "";
  function select(id: string) {
    setStepped(true);
    const target = sidebarStepTarget(pathname, window.location.search, id as WizardStepId);
    if (target.push === "router") {
      try { sessionStorage.setItem(FOCUS_STEP_KEY, id); } catch { /* storage blocked */ }
      router.push(target.url);
    } else if (id !== selected) window.history.pushState(null, "", target.url);
    else focusHeading();
  }
  // No hero (the identity) on My profile (its own header shows the avatar, name and flags), on the payment step (the gate, and Home's Payment step after it),
  // on the readiness screen (issue #227: score ring, Continue), on the live Home (issue #229) and on the Market (issue #230: its own header). The tracker shows on every screen.
  const readinessHome = pathname === PLAYER_HOME && !params.get("step") && !params.get("tab") && !!steps?.some(item => item.id === "welcome");
  const liveHome = live && pathname === PLAYER_HOME && !params.get("step") && !params.get("tab");
  const hero = pathname !== PLAYER_PROFILE && pathname !== PLAYER_MARKET && !payment && selected !== "onboarding" && !readinessHome && !liveHome;
  // One tab (Home, the rest locked) is no island: the logo goes Home, and the page keeps no room for it.
  // Issue #533: the Messages tab's badge follows the page's shared inbox socket, with no server refresh.
  // Issue #537: no badge until the count arrives (the tab's badge sits over its icon, so it moves nothing).
  const unread = useInboxUnread();
  const tabs = playerTabs(withMessagesBadge(groups, PLAYER_MESSAGES, unread ?? 0), pathname);
  // Issue #368: what the page on screen publishes into the tracker (the payment wizard's step, the CV form's sections, the footage total).
  const [published, setPublished] = useState<TrackerLive>({});
  const publish = useCallback<JourneyPublish>((key, value) => setPublished(current => {
    if (JSON.stringify(current[key] ?? null) === JSON.stringify(value ?? null)) return current;
    const next = { ...current };
    if (value === undefined) delete next[key]; else next[key] = value;
    return next;
  }), []);

  // Screens 07 to 12: once the profile is live, the page leads (no centred top bar, tracker or hero; Home draws its own header row with the bell), and the contacts card
  // moves to the end of Me. A step screen (`?step=`), the payment gate and every pre-live screen keep the onboarding chrome.
  const liveFrame = isLiveFrame({ live, payment, compact, pathname, step: params.get("step"), tab: params.get("tab") }), leanFrame = isLeanFrame({ liveFrame, payment, pathname });
  // Issue #537: the contacts card streams with a placeholder of its folded height; a player with no contacts loses the placeholder when the answer arrives.
  const contactsCard = contacts !== undefined && showsContacts(true, liveFrame, pathname)
    ? <StreamedSection value={contacts} fallback={CONTACTS_PLACEHOLDER}>{own => <PlayerContactsCard contacts={playerContactRows(own)} message={playerContactsMessage(own)} />}</StreamedSection> : null;
  const trackerSlot = journey === undefined ? null : <StreamedSection value={journey} fallback={TRACKER_PLACEHOLDER}>
    {resolved => { const view = resolved.tracker ? trackerProps(resolved.tracker, published, resolved.steps, id => select(id)) : null; return view && <JourneyTracker steps={view.steps} subSteps={view.subSteps} label="Your journey" />; }}
  </StreamedSection>;
  return (
    <ToastProvider>
      <PlayerShell name={name} countries={countries} position={position} avatar={accountId ? <Avatar name={name} seed={accountId} art="player" className="ds-player-shell__journey-avatar" decorative /> : undefined} compact={compact} card={hero} banner={guardian ? <GuardianFrameBanner frame={guardian} /> : undefined} brand={logo => <NavLink href={PLAYER_HOME} aria-label="FUTXPERFORM, Home" onClick={() => setStepped(false)}>{logo}</NavLink>}
        actions={notifications ? <NotificationsBell cardClassName="ds-player-menu" /> : undefined}
        topBar={isMessagesPage(pathname)}
        back={isConversationPage(pathname) && !guardian && !(payment && messaging) ? <NavLink href={PLAYER_MESSAGES}><Icon name="left" size={18} weight="bold" />All messages</NavLink> : undefined}
        tracker={trackerSlot}
        contacts={contactsCard} live={liveFrame} lean={leanFrame}
        tabs={tabs.length > 1 && <PlayerTabBar tabs={tabs} link={(tab, content, props) => <NavLink href={tab.href} {...props} onClick={tab.href === PLAYER_HOME ? () => setStepped(false) : undefined}>{content}</NavLink>} />}>
        <ConfirmProvider>{frame.node}{who.node}
        <JourneyLiveContext.Provider value={publish}><SidebarStepsContext.Provider value={frame.pending ? STEPS_PENDING : steps}><FootageDraftOwner.Provider value={email}>{children}</FootageDraftOwner.Provider></SidebarStepsContext.Provider></JourneyLiveContext.Provider></ConfirmProvider>
      </PlayerShell>
    </ToastProvider>
  );
}
