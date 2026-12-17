import { cache } from "react";
import { can } from "@/lib/permissions";
import { INVOICE_DETAILS_GATE } from "@/lib/invoice";
import { session } from "./auth";
import { db } from "./db";
import { ownPlayerProfileFromCopy, ownPlayerStepsFromCopy } from "./own-player-page";
import { paymentScreen, playerRedirect } from "./payment-flow";
import type { FlowDeps, PaymentScreen } from "./payment-flow";
import { flowDeps } from "./payment-flow-runtime";
import { playerIsLive, readLiveState } from "./player-stage";
import { supportMessagingEnabled } from "./support-messaging";
import { unpaidHome } from "./unpaid-home";
import type { UnpaidHome } from "./unpaid-home";

type SessionUser = NonNullable<Awaited<ReturnType<typeof session>>>["user"];

/**
 * Issue #537 (PRD #535, decisions 3 and 11): the `(app)` layout's gates, run once per request (`cache`) and shared by the layout and every streamed section and page that
 * calls it. Only these run before the shell: the session, the role and the redirect gates (`playerRedirect`, `paymentScreen`, `unpaidHome`).
 * - `redirect`: where the layout sends the request (signed out or disabled, a parent, a partner, a password to change).
 * - `open`: the signed-in user. `locked` is true while the payment or the invoice details gate holds every page; then the layout shows the gate in place of the page,
 *   so a streamed section or a page renders nothing (Next.js renders a page's RSC even when the layout does not show it: a page that skips its reads keeps locked values
 *   out of the payload).
 * - `messaging` (issue #438): the `support_messaging` setting is on while a gate holds the pages, so the player's own team thread (`/player/messages/team`) is the one page the
 *   gate lets through (`gateAllows`). Always false when no gate holds the pages.
 */
export type AppGate =
  | { kind: "redirect"; to: string }
  | { kind: "open"; user: SessionUser; deps: FlowDeps | null; screen: PaymentScreen | null; home: UnpaidHome | null; invoice: boolean; locked: boolean; messaging: boolean };

export const appGate = cache(async (): Promise<AppGate> => gateFor(await session({ allowParent: true, allowPartner: true })));

/**
 * Where a session that may not see an `(app)` page goes, or null when it may (the gates below still run). No read: the session alone decides it, so a client navigation
 * of such a user is refused before any page or section reads anything.
 */
export function gateRedirect(user: SessionUser | null | undefined): string | null {
  if (!user || user.status === "disabled") return "/login";
  // Plan 0109: a parent's only page is /parent (read only). Issue #268: a placement partner's pages are under /partner only.
  if (can(user, "parent.self")) return "/parent";
  if (can(user, "partner.self")) return "/partner";
  if (user.mustChangePassword) return "/change-password";
  return null;
}

/** The gates for this session (see `AppGate`). */
export async function gateFor(current: { user?: SessionUser | null } | null | undefined): Promise<AppGate> {
  const to = gateRedirect(current?.user);
  if (to || !current?.user) return { kind: "redirect", to: to ?? "/login" };
  const user = current.user;
  // Plan 0108: a new-flow player who has not paid sees the unpaid Home (issue #179) and the payment as step 1, in place of any page here. The contact read for the unpaid
  // Home runs beside the payment screen's read: from D1 only (issue #538), never GHL before the shell.
  const gate = await playerRedirect(await db(), user);
  const deps = gate === "/player/payment" ? await flowDeps() : null;
  const [screen, profile] = deps ? await Promise.all([paymentScreen(deps, user), ownPlayerProfileFromCopy()]) : [null, null];
  const home = deps && screen && profile ? await unpaidHome(deps, user, profile, screen).catch(() => null) : null;
  // Issue #176: after the payment, the compulsory invoice details screen, in place of any page, until it is sent. Its prefill streams (InvoiceSection).
  const invoice = gate === INVOICE_DETAILS_GATE, locked = !!screen || invoice;
  // Issue #438: read only while a gate holds the pages, so an open player's pages make no extra read.
  const messaging = locked && await supportMessagingEnabled(await db()).catch(() => false);
  return { kind: "open", user, deps, screen, home, invoice, locked, messaging };
}

export type SectionGuard = (options?: { unlocked?: boolean }) => Promise<SessionUser | null>;

/** The user a section may render for under these gates, or null: signed out, sent elsewhere, or (with `unlocked`) while a gate holds the pages. */
export function userOfGate(gate: AppGate, { unlocked = false }: { unlocked?: boolean } = {}): SessionUser | null {
  if (gate.kind !== "open" || (unlocked && gate.locked)) return null;
  return gate.user;
}

/** The signed-in user of a streamed section, or null (see `userOfGate`). Cached with the gates. */
export const sectionUser: SectionGuard = async (options = {}) => userOfGate(await appGate(), options);

/** True while a page must render nothing: signed out, sent elsewhere, or a gate holds every page (the layout shows the gate). */
export async function pageHeld(): Promise<boolean> {
  return (await sectionUser({ unlocked: true })) === null;
}

/**
 * Issue #438: true while the player's team thread page must render nothing: signed out, sent elsewhere, or a gate holds the pages and `support_messaging` is off. With the
 * setting on, the thread is the one page the gate lets through (the layout picks it by its path, `SupportThreadGate`).
 */
export const threadHeldBy = (gate: AppGate): boolean => gate.kind !== "open" || (gate.locked && !gate.messaging);
export async function threadHeld(): Promise<boolean> {
  return threadHeldBy(await appGate());
}

/**
 * Issue #229: a player's tabs (Market and Opportunities once the profile is live) are part of the first paint, so the live check runs before the shell. A new-flow player is
 * live once `profile_live_at` is set (one D1 row); only an old-flow player needs the wizard steps (`playerIsLive`). Cached per request.
 * Issue #538 (PRD #535, AC 6): D1 only. The steps come from the D1 contact copy (`ownPlayerStepsFromCopy`); with no copy yet the check is the D1 migration date alone
 * (a migrated player is live), and GHL is never read before the shell.
 */
export const playerLiveNow = cache(async (accountId: string): Promise<boolean> => {
  const database = await db();
  const state = await readLiveState(database, accountId).catch(() => null);
  if (state?.newFlow) return !!state.liveAt;
  return playerIsLive(database, accountId, await ownPlayerStepsFromCopy());
});
