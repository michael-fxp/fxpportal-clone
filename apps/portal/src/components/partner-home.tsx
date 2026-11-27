"use client";
import Link from "next/link";
import { useState } from "react";
import type { ReactNode } from "react";
import { Button, HomeGreeting, HomeSection, Item, ItemGroup, PlayerShell, StatusBadge, buttonClass } from "@fxp/design-system";
import { PARTNER_COPY, partnerPlayerPath } from "@/lib/partner-portal";
import type { PartnerPlayer } from "@/lib/partner-portal";

/** The partner pages' frame (issue #268): the player look (the player shell, no admin sidebar) with Sign out. */
export function PartnerFrame({ name, children }: { name: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
    location.assign("/login");
  }
  return (
    <PlayerShell name={name} card={false} actions={<Button variant="secondary" size="small" disabled={busy} onClick={() => void signOut()}>{PARTNER_COPY.signOut}</Button>} className="partner-page">
      <div className="fxp-stack">{children}</div>
    </PlayerShell>
  );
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
 * the assignment ref. The opportunity form (slice C) replaces the second section.
 */
export function PartnerHome({ name, players }: { name: string; players: PartnerPlayer[] }) {
  return (
    <PartnerFrame name={name}>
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
      <HomeSection title={PARTNER_COPY.opportunitiesTitle}><p className="muted">{PARTNER_COPY.opportunitiesSoon}</p></HomeSection>
      <p className="muted">{PARTNER_COPY.support}</p>
    </PartnerFrame>
  );
}
