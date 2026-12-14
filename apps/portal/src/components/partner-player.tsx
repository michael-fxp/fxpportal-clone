"use client";
import { NavLink } from "./nav-link";
import { Icon } from "@fxp/design-system";
import { useCrumbTitle } from "./crumb-title";
import { PartnerFrame, PartnerPlayerDetail } from "./partner-home";
import { PARTNER_COPY } from "@/lib/partner-portal";
import type { PartnerPlayer } from "@/lib/partner-portal";

/**
 * Issue #268, slice B: one assigned player for the partner, by direct link: the allow-listed facts, the contact-free CV (only the confirmed partner copy, through the
 * partner route) and the full final highlight video (streamed through the partner route), each with its empty state. Never a `/cv/…` or `/card/…` link.
 * Issue #473: the same layout as the Open modal on My players (`PartnerPlayerDetail`).
 */
export function PartnerPlayerView({ player }: { player: PartnerPlayer }) {
  // Issue #398: the top bar names the player (My players / <name>).
  useCrumbTitle(player.name);
  return (
    <PartnerFrame>
      <p><NavLink href="/partner" className="partner-page__back"><Icon name="arrow-left" size={16} /> {PARTNER_COPY.back}</NavLink></p>
      <h1 className="ds-home-section__title">{player.name}</h1>
      <PartnerPlayerDetail player={player} />
    </PartnerFrame>
  );
}
