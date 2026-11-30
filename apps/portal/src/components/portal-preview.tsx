import type { ReactNode } from "react";
import { PaidHomeView } from "./paid-home";
import { PlayerMarketView } from "./player-market";
import { PlayerOpportunitiesView } from "./player-opportunities";
import { MembershipPageView } from "./membership-page";
import { PlayerClubCard } from "./player-club-card";
import { PortalPreview } from "./unpaid-home";
import { PREVIEW_LOCKED, PREVIEW_PAY_HREF, SAMPLE_FEEDBACK_LOCKED, SAMPLE_INVOICES_LOCKED, SAMPLE_REQUESTED_LOCKED } from "@/lib/portal-preview";
import type { PortalPreviews, PreviewAreaId } from "@/lib/portal-preview";

/**
 * Issue #272: the five preview bodies of the payment gate, each the paid view itself (no copied markup) in the preview frame. Home marks its sample blocks; Market blurs the
 * club feedback; Opportunities locks its requests and blurs the Requested list; Me is the club card built from the player's own values, with Download CV and Share card locked;
 * Membership shows the real program and price, sample invoices blurred, and no fetch.
 */
export function portalPreviewBodies(previews: PortalPreviews, accountId: string): Record<PreviewAreaId, ReactNode> {
  return {
    home: <PortalPreview area="home"><PaidHomeView home={previews.home} preview={{ sample: ["status", "oneThing", "result"], href: PREVIEW_PAY_HREF }} /></PortalPreview>,
    market: <PortalPreview area="market"><PlayerMarketView market={previews.market} preview={{ feedbackLocked: SAMPLE_FEEDBACK_LOCKED }} /></PortalPreview>,
    opportunities: <PortalPreview area="opportunities"><PlayerOpportunitiesView data={previews.opportunities} preview={{ requestedLocked: SAMPLE_REQUESTED_LOCKED }} /></PortalPreview>,
    me: (
      <PortalPreview area="me">
        <PlayerClubCard audience="player" card={previews.me} contactHref={PREVIEW_PAY_HREF} download={{ state: "disabled", reason: PREVIEW_LOCKED }} shareUrl={PREVIEW_PAY_HREF} avatarSeed={accountId} />
      </PortalPreview>
    ),
    membership: <PortalPreview area="membership"><MembershipPageView view={previews.membership} invoicing={false} preview={{ href: PREVIEW_PAY_HREF, invoicesLocked: SAMPLE_INVOICES_LOCKED }} /></PortalPreview>,
  };
}
