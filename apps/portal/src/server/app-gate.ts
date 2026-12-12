import { cache } from "react";
import { can } from "@/lib/permissions";
import { INVOICE_DETAILS_GATE } from "@/lib/invoice";
import { session } from "./auth";
import { db } from "./db";
import { ownPlayerProfile, ownPlayerSteps } from "./own-player-page";
import { paymentScreen, playerRedirect } from "./payment-flow";
import type { FlowDeps, PaymentScreen } from "./payment-flow";
import { flowDeps } from "./payment-flow-runtime";
import { playerIsLive, readLiveState } from "./player-stage";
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
 */
export type AppGate =
  | { kind: "redirect"; to: string }
  | { kind: "open"; user: SessionUser; deps: FlowDeps | null; screen: PaymentScreen | null; home: UnpaidHome | null; invoice: boolean; locked: boolean };

export const appGate = cache(async (): Promise<AppGate> => {
  const current = await session({ allowParent: true, allowPartner: true });
  if (!current?.user || current.user.status === "disabled") return { kind: "redirect", to: "/login" };
  const user = current.user;
  // Plan 0109: a parent's only page is /parent (read only). Issue #268: a placement partner's pages are under /partner only.
  if (can(user, "parent.self")) return { kind: "redirect", to: "/parent" };
  if (can(user, "partner.self")) return { kind: "redirect", to: "/partner" };
  if (user.mustChangePassword) return { kind: "redirect", to: "/change-password" };
  // Plan 0108: a new-flow player who has not paid sees the unpaid Home (issue #179) and the payment as step 1, in place of any page here. The contact read for the unpaid
  // Home runs beside the payment screen's read.
  const gate = await playerRedirect(await db(), user);
  const deps = gate === "/player/payment" ? await flowDeps() : null;
  const [screen, profile] = deps ? await Promise.all([paymentScreen(deps, user), ownPlayerProfile()]) : [null, null];
  const home = deps && screen && profile ? await unpaidHome(deps, user, profile, screen).catch(() => null) : null;
  // Issue #176: after the payment, the compulsory invoice details screen, in place of any page, until it is sent. Its prefill streams (InvoiceSection).
  const invoice = gate === INVOICE_DETAILS_GATE;
  return { kind: "open", user, deps, screen, home, invoice, locked: !!screen || invoice };
});

/** The signed-in user of a streamed section, or null: signed out, sent elsewhere, or (with `unlocked`) while a gate holds the pages. Cached with the gates. */
export async function sectionUser({ unlocked = false }: { unlocked?: boolean } = {}): Promise<SessionUser | null> {
  const gate = await appGate();
  if (gate.kind !== "open" || (unlocked && gate.locked)) return null;
  return gate.user;
}

/** True while a page must render nothing: signed out, sent elsewhere, or a gate holds every page (the layout shows the gate). */
export async function pageHeld(): Promise<boolean> {
  return (await sectionUser({ unlocked: true })) === null;
}

/**
 * Issue #229: a player's tabs (Market and Opportunities once the profile is live) are part of the first paint, so the live check runs before the shell. A new-flow player is
 * live once `profile_live_at` is set (one D1 row); only an old-flow player needs the wizard steps (`playerIsLive`). Cached per request.
 */
export const playerLiveNow = cache(async (accountId: string): Promise<boolean> => {
  const database = await db();
  const state = await readLiveState(database, accountId).catch(() => null);
  if (state?.newFlow) return !!state.liveAt;
  return playerIsLive(database, accountId, await ownPlayerSteps());
});
