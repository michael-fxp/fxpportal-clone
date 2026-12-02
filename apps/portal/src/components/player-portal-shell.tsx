"use client";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { Avatar, PlayerContactsCard, PlayerShell, PlayerStepStrip, PlayerTabBar, ToastProvider } from "@fxp/design-system";
import type { PlayerContact, PlayerCountry, PlayerPosition, PlayerTab, SidebarGroupData } from "@fxp/design-system";
import { NotificationsBell } from "./notifications";
import { FOCUS_STEP_KEY, PLAYER_HOME, SidebarStepsContext, focusHeading, sidebarStepTarget } from "./player-sidebar-steps";
import { stepFromQuery } from "@/lib/player-wizard";
import type { WizardStep, WizardStepId } from "@/lib/player-wizard";
import { FootageDraftOwner } from "@/lib/footage-draft";
import type { ContactTarget } from "@/lib/whatsapp";
import type { OwnContacts } from "@/server/own-contacts";

/** The tap log (issue #181): a beacon, so the WhatsApp link opens at once and the request survives leaving the page. The server takes the registration from the session. */
export const CONTACT_TAP_PATH = "/api/player/contacts/tap";
function logTap(target: ContactTarget) {
  const body = JSON.stringify({ target });
  try { if (navigator.sendBeacon?.(CONTACT_TAP_PATH, body)) return; } catch { /* fall back to fetch */ }
  void fetch(CONTACT_TAP_PATH, { method: "POST", body, keepalive: true, credentials: "same-origin" }).catch(() => undefined);
}

/** The contacts card's rows (issue #181): the closer (photo or drawn avatar, name, WhatsApp) and FXP Support (WhatsApp, reply time). Null contacts (not a player, or none): no card. */
export function playerContactRows(contacts: OwnContacts | null | undefined, onTap: (target: ContactTarget) => void = logTap): PlayerContact[] {
  if (!contacts) return [];
  const rows: PlayerContact[] = [];
  if (contacts.closer) {
    const closer = contacts.closer;
    rows.push({ key: "closer", role: "Your closer", name: closer.name, href: closer.href, actionLabel: "WhatsApp", onAction: () => onTap("closer"),
      note: closer.viaSupport && closer.href ? "Messages go through FXP Support" : undefined,
      avatar: <Avatar name={closer.name} src={closer.image ?? undefined} seed={closer.image ? undefined : closer.id} decorative /> });
  }
  if (contacts.support) rows.push({ key: "support", role: "Questions", name: "FXP Support", icon: "messages", note: "We reply within 2 business days", href: contacts.support.href, actionLabel: "WhatsApp", onAction: () => onTap("support") });
  return rows;
}

/** My profile: its own header is the same PlayerIdentity (avatar, name, flags, position), so the shell hides its identity there. */
const PLAYER_PROFILE = "/player/profile";
const PLAYER_MARKET = "/player/market";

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
 * One player card: the PlayerIdentity (avatar, name, eligible-country flags, then the position with its mini pitch), the wizard steps as a disclosure row (open: a vertical list) and the next step.
 * The logo in the centre of the top bar, the bell on the right; the pages in the tab island. No account menu: its pages are the tabs, and Sign out is on Settings (SignOutCard).
 * Compact (a step screen) when the page was opened on a `?step=` or the player picked a step here. Home's wizard writes `?step=` into the address on load,
 * so the address alone cannot tell Home from a step screen; the choice is kept in state and follows client navigation without a reload.
 */
export function PlayerPortalShell({ name, accountId, email, countries, position, groups, notifications, steps, payment = false, live = false, contacts, children }: { name: string; accountId: string; email: string; countries?: readonly PlayerCountry[]; position?: PlayerPosition; groups: readonly SidebarGroupData[]; notifications: boolean; steps?: readonly WizardStep[];
  /** The payment step (the gate before the payment is sent: terms, the payment wizard, proof sent): no hero, the step has its own stepper. */
  payment?: boolean;
  /** Issue #229: the profile is live, so plain Home is the live Home (its own greeting and status): no hero there. */
  live?: boolean;
  /** Issue #181: the closer and FXP Support for the contacts card, loaded by the layout; part of the frame, not of the page's blocks. */
  contacts?: OwnContacts | null; children: ReactNode }) {
  const pathname = usePathname(), params = useSearchParams(), router = useRouter();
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
  // No hero on My profile (its own header shows the avatar, name and flags) nor on the payment step: the gate (terms, payment wizard, proof sent) and, after it,
  // Home's Payment step (the receipt). There the journey card would only repeat "Payment, 1 of 6" above the payment's own stepper, with every other step locked.
  // Issue #227: a new-flow player's plain Home is the readiness screen (score ring, rows, Continue), which replaces the journey card.
  const readinessHome = pathname === PLAYER_HOME && !params.get("step") && !params.get("tab") && !!steps?.some(item => item.id === "welcome");
  const liveHome = live && pathname === PLAYER_HOME && !params.get("step") && !params.get("tab");
  // Issue #230: the Market tab has its own header (YOUR MARKET), so no hero there.
  const hero = pathname !== PLAYER_PROFILE && pathname !== PLAYER_MARKET && !payment && selected !== "onboarding" && !readinessHome && !liveHome;
  // One tab (Home, the rest locked) is no island: the logo goes Home, and the page keeps no room for it.
  const tabs = playerTabs(groups, pathname);
  const nextStep = steps?.find(item => item.state === "current");
  const contactRows = playerContactRows(contacts);
  return (
    <ToastProvider>
      <PlayerShell name={name} countries={countries} position={position} avatar={accountId ? <Avatar name={name} seed={accountId} art="player" className="ds-player-shell__journey-avatar" decorative /> : undefined} compact={compact} card={hero} next={nextStep?.title} onNext={nextStep && (() => select(nextStep.id))} brand={logo => <Link href={PLAYER_HOME} aria-label="FUTXPERFORM, Home" onClick={() => setStepped(false)}>{logo}</Link>}
        actions={notifications ? <NotificationsBell cardClassName="ds-player-menu" /> : undefined}
        steps={steps && <PlayerStepStrip steps={steps} selected={selected} onSelect={select} label="Setup steps" title="Your journey" />}
        contacts={contactRows.length > 0 && <PlayerContactsCard contacts={contactRows} />}
        tabs={tabs.length > 1 && <PlayerTabBar tabs={tabs} link={(tab, content, props) => <Link href={tab.href} {...props} onClick={tab.href === PLAYER_HOME ? () => setStepped(false) : undefined}>{content}</Link>} />}>
        <SidebarStepsContext.Provider value={steps}><FootageDraftOwner.Provider value={email}>{children}</FootageDraftOwner.Provider></SidebarStepsContext.Provider>
      </PlayerShell>
    </ToastProvider>
  );
}
