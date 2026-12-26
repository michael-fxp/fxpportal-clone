"use client";
import { ButtonGroup, ButtonGroupItem, ButtonGroupLink, FormField, HomeSection, Input, useCopy } from "@fxp/design-system";
import { REFERRAL_COPY, referralWhatsappUrl } from "@/lib/referral";
import type { ReferralLink } from "@/server/referrals";

/** Issue #795: the personal application link on Home, with Copy and WhatsApp. The player sees their own; under 18 only the guardian gets this card (the server sends the child nothing). */
export function ReferralCard({ link, playerName }: { link: ReferralLink; playerName: string }) {
  const { state, copy } = useCopy(link.url), child = playerName.trim().split(/\s+/)[0] || "your child";
  const line = link.audience === "player" ? REFERRAL_COPY.player : link.audience === "guardian" ? REFERRAL_COPY.guardian(child) : REFERRAL_COPY.adultChild(child);
  return (
    <div className="ds-home">
      <HomeSection title={REFERRAL_COPY.title}>
        <p className="muted">{line}</p>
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
