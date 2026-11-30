import type { PreviewArea } from "@fxp/design-system";
import type { ClubCardData } from "./club-card";
import type { MembershipView } from "./membership";
import { firstNameCaps, greeting } from "./player-stage";
import { previewSample } from "./portal-preview-sample";
import type { PaidHome } from "@/server/paid-home";
import type { PlayerMarket } from "@/server/market";
import type { PlayerOpportunities } from "@/server/opportunity-requests";
import type { UnpaidHome } from "@/server/unpaid-home";

/**
 * Issue #272: the portal preview. Before payment, an unpaid new-flow player opens `/player/home?preview=<area>` from the "Preview your portal" card and sees the paid screen of
 * that area, built here from two sources only: the player's own values the unpaid Home already read (`UnpaidHome`), and the fictional sample module. Pure: no D1 read.
 */
export const PREVIEW_AREAS = [
  { id: "home", label: "Home", icon: "home", href: "/player/home?preview=home" },
  { id: "market", label: "Market", icon: "globe", href: "/player/home?preview=market" },
  { id: "opportunities", label: "Opportunities", icon: "briefcase", href: "/player/home?preview=opportunities" },
  { id: "me", label: "Me", icon: "user", href: "/player/home?preview=me" },
  { id: "membership", label: "Membership", icon: "membership", href: "/player/home?preview=membership" },
] as const satisfies readonly PreviewArea[];
export type PreviewAreaId = typeof PREVIEW_AREAS[number]["id"];
/** A known area, else null (the gate then shows the unpaid Home). */
export const previewArea = (value: string | null | undefined): PreviewAreaId | null => PREVIEW_AREAS.find(area => area.id === value)?.id ?? null;

/** The payment step (the same as `PAY_HREF` of the unpaid Home, a client module): every sample link and the Me card's actions point here. */
export const PREVIEW_PAY_HREF = "/player/home?step=onboarding";
export const PREVIEW_LOCKED = "Unlocks when your payment lands";
export const PREVIEW_CARD_TITLE = "Preview your portal";
export const PREVIEW_CARD_LINE = "See each part of your portal before your payment lands.";
export const PREVIEW_BANNER = "Preview · Unlocks when your payment lands";
export const PREVIEW_BACK = "Back to Home";
export const SAMPLE_FEEDBACK_LOCKED = "Club feedback shows here once clubs see your profile";
export const SAMPLE_REQUESTED_LOCKED = "Your requests show here once you can request";
export const SAMPLE_INVOICES_LOCKED = "Your invoices show here after your payment";
/** What the payment prompt says when the player taps a locked action in each preview. */
export const PREVIEW_PROMPT: Record<PreviewAreaId, string> = {
  home: "Your status, the one thing to do today and news from the FXP network open when your payment lands.",
  market: "Your market, your stage and club feedback open when your payment lands.",
  opportunities: "Once your payment lands and your profile is live, you request the opportunities that fit you here.",
  me: "Download your CV, share your card and contact FXP once your payment lands.",
  membership: "Your member card, documents and invoices open when your payment lands.",
};

/** The parts of the payment screen the Membership preview shows: the real program, windows and price. */
export type PreviewOffer = { packageLabel: string; windows: string; price: string };

export type PortalPreviews = {
  home: PaidHome; market: PlayerMarket; opportunities: PlayerOpportunities; me: ClubCardData; membership: MembershipView;
};

/** The five previews: own values from `home` and `offer`, the rest from the sample. `href` is the payment step: every sample link points there. */
export function portalPreviews(home: UnpaidHome, offer: PreviewOffer | null, href: string, clock: { zone: string; nowMs: number }): PortalPreviews {
  const sample = previewSample(href), own = home.own;
  const regions = home.marketLine?.replace(/^Your market: /, "") ?? "";
  const position = home.cv.position;
  const withPosition = <T extends { detail: string }>(card: T): T => (position ? { ...card, detail: `${position} · ${card.detail}` } : card);
  return {
    home: {
      greeting: greeting(clock.zone, clock.nowMs), name: firstNameCaps(home.cv.name) || home.cv.name,
      status: sample.home.status, unpaidLine: null, oneThing: sample.home.oneThing,
      window: home.daysToWindow, opportunities: home.opportunities.length, result: sample.home.result,
    },
    market: { ...sample.market, unpaidLine: null },
    opportunities: {
      ...sample.opportunities, fits: sample.opportunities.fits.map(withPosition), all: sample.opportunities.all.map(withPosition),
      requested: sample.opportunities.requested.map(withPosition),
    },
    me: {
      contactId: "", name: home.cv.name, position: position ? { code: own?.positionCode ?? position, name: position } : null, age: null, height: "", foot: "",
      nationality: home.cv.nationality ? { name: home.cv.nationality, code: own?.nationalityCode ?? "" } : null, photoUrl: null,
      now: { club: "", level: "" }, target: { level: home.cv.level ?? "", regions: regions ? [regions] : [] },
      passport: { region: own?.passport.region ?? "", countries: own?.passport.countries ?? [] }, video: null,
    },
    membership: {
      name: home.cv.name, memberNumber: "On payment", memberSince: "your first payment",
      program: { label: offer?.packageLabel || home.program || "Your program", window1: offer?.windows || "Set with your closer", window2: null },
      investment: { label: offer?.price || "Set with your closer", next: "Due to secure your spot" },
      invoices: sample.membership.invoices,
      upgrade: (offer?.packageLabel || home.program) === "One Window" ? sample.membership.upgrade : null,
    },
  };
}
