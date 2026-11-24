"use client";
import { useState } from "react";
import { Alert, Button, ConfirmModal, PropertyList, PropertyRow, UpgradeOffer } from "@fxp/design-system";
import { UPGRADE_COPY } from "@/lib/package-upgrade";
import type { UpgradeView } from "@/server/payment-flow";
import { PAY_HREF } from "./unpaid-home";

/**
 * Issue #226: "Add window 2 before you pay" on the payment screen (Portal Pack ch.3). The staircase shows Now, window 1 covered and window 2 not covered yet; the box shows the
 * upgrade amount and the price after paying. The button opens a confirm step with the new total (and split) before anything is saved; on success it opens the payment screen again (PAY_HREF) with the new price.
 * Not location.reload(): the wizard drops ?step=onboarding from the address at step 1, so a reload would land on the unpaid Home.
 */
export function PackageUpgradeCard({ upgrade }: { upgrade: UpgradeView }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function confirm() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/player/payment/upgrade", { method: "POST" });
      if (response.ok) { window.location.replace(PAY_HREF); return; }
      setError(((await response.json().catch(() => ({}))) as { error?: string }).error || "Your upgrade could not be saved. Try again.");
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    setBusy(false);
  }
  return <>
    <UpgradeOffer className="pay-upgrade" eyebrow={UPGRADE_COPY.eyebrow} title={UPGRADE_COPY.title}
      steps={[{ label: "Now", state: "now" }, { label: upgrade.window1, state: "covered" }, { label: `${upgrade.window2Months} months later`, caption: UPGRADE_COPY.notCovered, state: "open" }]}
      offerTitle={UPGRADE_COPY.cardTitle} price={upgrade.amount} laterPrice={`${upgrade.after} after you pay`} line={UPGRADE_COPY.line}
      action={<Button type="button" onClick={() => { setError(""); setOpen(true); }}>{UPGRADE_COPY.button}</Button>} note={UPGRADE_COPY.note} />
    {open && (
      <ConfirmModal open title="Upgrade to Two Window?" confirmLabel={UPGRADE_COPY.button} busy={busy} error={error} onConfirm={confirm} onClose={() => { if (!busy) setOpen(false); }}
        description="Your program covers window 1 and window 2. Your payment screen updates to the new amount.">
        <PropertyList aria-label="Your new plan">
          <PropertyRow label="Windows">{`${upgrade.window1} and ${upgrade.window2}`}</PropertyRow>
          <PropertyRow label="New price">{upgrade.totalLocal ? `${upgrade.total} (${upgrade.totalLocal})` : upgrade.total}</PropertyRow>
          {upgrade.split && <PropertyRow label="Payment">{`${upgrade.split.first} now, then ${upgrade.split.second}`}</PropertyRow>}
        </PropertyList>
        {error ? null : <Alert tone="info">Your Acceptance Letter stays as sent. We email you the new amount.</Alert>}
      </ConfirmModal>
    )}
  </>;
}
