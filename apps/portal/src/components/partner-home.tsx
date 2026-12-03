"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { HomeGreeting, HomeSection, Icon, Item, ItemGroup, StatusBadge, buttonClass } from "@fxp/design-system";
import { PARTNER_OPPORTUNITIES_PATH } from "@/lib/partner-opportunities";
import { PARTNER_COPY, partnerPlayerPath } from "@/lib/partner-portal";
import type { PartnerPlayer } from "@/lib/partner-portal";

/**
 * The partner pages' body (issue #268). Issue #398: the sidebar, the top bar and the account menu (Sign out) come from the partner layout (`PartnerShell`), so this is
 * only the page's column; it no longer draws the player shell.
 */
export function PartnerFrame({ children }: { children: ReactNode }) {
  return <div className="fxp-stack partner-page">{children}</div>;
}

/** "Position · 19 · EU · Tier 3": the player's facts that are known, in one line. */
export const partnerFacts = (player: PartnerPlayer) => [player.position, player.age === null ? "" : String(player.age), player.passport, player.level].filter(Boolean).join(" · ") || PARTNER_COPY.unknown;

/** The CV and video states of one player, in words (the tone never carries meaning alone). */
export function PartnerAssetBadges({ player }: { player: PartnerPlayer }) {
  return (
    <span className="partner-page__badges">
      <StatusBadge tone={player.cv ? "success" : "neutral"} icon={player.cv ? "file-text" : undefined}>{player.cv ? PARTNER_COPY.cvReady : PARTNER_COPY.cvMissing}</StatusBadge>{" "}
      <StatusBadge tone={player.video ? "success" : "neutral"} icon={player.video ? "film" : undefined}>{player.video ? PARTNER_COPY.videoReady : PARTNER_COPY.videoMissing}</StatusBadge>
    </span>
  );
}

/**
 * Issue #268, slice B: the partner's landing page. Every player assigned to the partner (owner decision 3), with the CV and video state, each opening its own page by
 * the assignment ref. Slice C: the second section opens the opportunity form (/partner/opportunities).
 */
export function PartnerHome({ name, players }: { name: string; players: PartnerPlayer[] }) {
  return (
    <PartnerFrame>
      <HomeGreeting greeting={PARTNER_COPY.title} name={name} />
      <p className="muted">{PARTNER_COPY.intro}</p>
      <HomeSection title={PARTNER_COPY.playersTitle}>
        {players.length ? (
          <div className="fxp-stack">
            <p className="muted">{PARTNER_COPY.playersIntro}</p>
            <ItemGroup aria-label={PARTNER_COPY.playersTitle}>
              {players.map(player => (
                <Item key={player.ref} variant="outline" icon="user" title={<Link href={partnerPlayerPath(player.ref)}>{player.name}</Link>}
                    description={<>{partnerFacts(player)}<br /><PartnerAssetBadges player={player} /></>}
                    actions={<Link className={buttonClass({ variant: "secondary", size: "small" })} href={partnerPlayerPath(player.ref)} aria-label={`${PARTNER_COPY.open} ${player.name}`}>{PARTNER_COPY.open}</Link>} />
              ))}
            </ItemGroup>
          </div>
        ) : <p className="muted">{PARTNER_COPY.noPlayers}</p>}
      </HomeSection>
      <HomeSection title={PARTNER_COPY.opportunitiesTitle}>
        <div className="fxp-stack">
          <p className="muted">{PARTNER_COPY.opportunitiesIntro}</p>
          <p><Link className={buttonClass({ variant: "secondary", size: "small" })} href={PARTNER_OPPORTUNITIES_PATH}><Icon name="megaphone" size={16} /> {PARTNER_COPY.opportunitiesOpen}</Link></p>
        </div>
      </HomeSection>
      <p className="muted">{PARTNER_COPY.support}</p>
    </PartnerFrame>
  );
}
