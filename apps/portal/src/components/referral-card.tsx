"use client";
import { Alert, ButtonGroup, ButtonGroupItem, ButtonGroupLink, FormField, HomeSection, Input, PropertyList, PropertyRow, StatTile, StatTiles, useCopy } from "@fxp/design-system";
import { REFERRAL_COPY, referralWhatsappUrl } from "@/lib/referral";
import { REFERRALS_FOR_BONUS, REFERRAL_PERIOD_DAYS } from "@/lib/referral-rewards";
import type { Payee, ReferralProgress } from "@/lib/referral-rewards";
import type { ReferralLink } from "@/server/referrals";

/** Issue #796: friends paid out of 5, days left out of 90, the amount earned, and a completed player's price with their credit. Never anything about a friend. */
function Progress({ progress, payTo }: { progress: ReferralProgress; payTo: Record<Payee, string> }) {
  const { cash = [], credit, freeUntil, freeExcept, price } = progress;
  return (
    <>
      <StatTiles>
        <StatTile value={`${progress.paid} of ${REFERRALS_FOR_BONUS}`} label="Referrals paid" />
        <StatTile value={progress.daysLeft} label={`Days left out of ${REFERRAL_PERIOD_DAYS}`} tone={progress.started ? "gold" : "muted"} />
        <StatTile value={progress.earned} label="Amount earned" />
      </StatTiles>
      {!progress.started && <p className="muted">Your {REFERRAL_PERIOD_DAYS} days start when the next friend applies with the link.</p>}
      {(cash.length > 0 || credit || freeUntil || price) && (
        <PropertyList aria-label="Your referral rewards">
          {cash.map(({ payee, total, owed }) => <PropertyRow key={payee} label="Cash">{total}{owed ? `. We still owe ${payTo[payee]} ${owed}.` : `, paid to ${payTo[payee]}.`}</PropertyRow>)}
          {credit && <PropertyRow label="Credit">{credit.total} off the next window. {credit.first ? `${credit.first} of it expires` : "It expires"} on {credit.until}.</PropertyRow>}
          {freeUntil && <PropertyRow label="Free window">The next window is free until {freeUntil}{freeExcept && `, except ${freeExcept} of this credit that was already used`}.</PropertyRow>}
          {price && <PropertyRow label="Next window price"><strong>{price.now}</strong>{price.before && ` instead of ${price.before}`}</PropertyRow>}
        </PropertyList>
      )}
    </>
  );
}

/** Issue #795: the personal application link on Home, with Copy and WhatsApp. The player sees their own; under 18 only the guardian gets this card (the server sends the child nothing). */
export function ReferralCard({ link, progress, playerName }: { link: ReferralLink; progress: ReferralProgress | null; playerName: string }) {
  const { state, copy } = useCopy(link.url), child = playerName.trim().split(/\s+/)[0] || "your child";
  const line = link.audience === "player" ? REFERRAL_COPY.player : link.audience === "guardian" ? REFERRAL_COPY.guardian(child) : REFERRAL_COPY.adultChild(child);
  // Who the ledger owes, in the words of who looks: the player, or a guardian.
  const payTo = link.audience === "player" ? { player: "you", parent: "your parent or guardian" } : { player: child, parent: "you" };
  return (
    <div className="ds-home">
      <HomeSection title={REFERRAL_COPY.title}>
        <p className="muted">{line}</p>
        {progress ? <Progress progress={progress} payTo={payTo} /> : <Alert tone="error">Your referral rewards could not be loaded. Try again.</Alert>}
        <FormField label={REFERRAL_COPY.label}><Input readOnly value={link.url} onFocus={event => event.currentTarget.select()} /></FormField>
        <ButtonGroup label="Share your link" stack>
          <ButtonGroupItem icon={state === "done" ? "check" : "copy"} onClick={copy}>{state === "done" ? "Copied" : state === "failed" ? "Could not copy" : "Copy link"}</ButtonGroupItem>
          <ButtonGroupLink icon="whatsapp" href={referralWhatsappUrl(link.url)} target="_blank" rel="noopener noreferrer">Share on WhatsApp</ButtonGroupLink>
        </ButtonGroup>
        <span className="sr-only" aria-live="polite">{state === "done" ? "Link copied" : state === "failed" ? "Could not copy the link" : ""}</span>
      </HomeSection>
    </div>
  );
}
