"use client";
import { useState } from "react";
import { Button, HomeGreeting, HomeSection, PlayerShell } from "@fxp/design-system";
import { PARTNER_COPY } from "@/lib/partner-portal";

/**
 * Issue #268, slice A: the partner's landing page in the player look (the player shell, no admin sidebar), with Sign out. It only says what is coming next;
 * the assigned players (slice B) and the opportunity form (slice C) replace the two sections.
 */
export function PartnerHome({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
    location.assign("/login");
  }
  return (
    <PlayerShell name={name} card={false} actions={<Button variant="secondary" size="small" disabled={busy} onClick={() => void signOut()}>{PARTNER_COPY.signOut}</Button>} className="partner-page">
      <div className="fxp-stack">
        <HomeGreeting greeting={PARTNER_COPY.title} name={name} />
        <p className="muted">{PARTNER_COPY.intro}</p>
        <HomeSection title={PARTNER_COPY.playersTitle}><p className="muted">{PARTNER_COPY.playersSoon}</p></HomeSection>
        <HomeSection title={PARTNER_COPY.opportunitiesTitle}><p className="muted">{PARTNER_COPY.opportunitiesSoon}</p></HomeSection>
        <p className="muted">{PARTNER_COPY.support}</p>
      </div>
    </PlayerShell>
  );
}
