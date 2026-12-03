"use client";
import Link from "next/link";
import { ClubHighlight, HomeSection, Icon, PropertyList, PropertyRow } from "@fxp/design-system";
import { CvPartnerViewer } from "./cv-partner-viewer";
import { useCrumbTitle } from "./crumb-title";
import { PartnerAssetBadges, PartnerFrame } from "./partner-home";
import { PARTNER_COPY, partnerCvPath, partnerVideoPath } from "@/lib/partner-portal";
import type { PartnerPlayer } from "@/lib/partner-portal";

/**
 * Issue #268, slice B: one assigned player for the partner: the allow-listed facts, the contact-free CV (only the confirmed partner copy, through the partner route) and
 * the full final highlight video (streamed through the partner route). "CV not available" / "Video not ready" when there is none yet. Never a `/cv/…` or `/card/…` link.
 */
export function PartnerPlayerView({ player }: { player: PartnerPlayer }) {
  // Issue #398: the top bar names the player (My players / <name>).
  useCrumbTitle(player.name);
  return (
    <PartnerFrame>
      <p><Link href="/partner" className="partner-page__back"><Icon name="arrow-left" size={16} /> {PARTNER_COPY.back}</Link></p>
      <h1 className="ds-home-section__title">{player.name}</h1>
      <HomeSection title={PARTNER_COPY.details}>
        <PropertyList aria-label={PARTNER_COPY.details}>
          <PropertyRow label={PARTNER_COPY.position}>{player.position || PARTNER_COPY.unknown}</PropertyRow>
          <PropertyRow label={PARTNER_COPY.age}>{player.age ?? PARTNER_COPY.unknown}</PropertyRow>
          <PropertyRow label={PARTNER_COPY.passport}>{player.passport || PARTNER_COPY.unknown}</PropertyRow>
          <PropertyRow label={PARTNER_COPY.level}>{player.level || PARTNER_COPY.unknown}</PropertyRow>
        </PropertyList>
        <p><PartnerAssetBadges player={player} /></p>
      </HomeSection>
      <HomeSection title={PARTNER_COPY.cvTitle}>
        {player.cv ? <CvPartnerViewer src={partnerCvPath(player.ref)} /> : <p className="muted">{PARTNER_COPY.cvMissingText}</p>}
      </HomeSection>
      <ClubHighlight title={PARTNER_COPY.videoTitle} src={player.video ? partnerVideoPath(player.ref) : null} emptyText={PARTNER_COPY.videoMissingText} />
    </PartnerFrame>
  );
}
