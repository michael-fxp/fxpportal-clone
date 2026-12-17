"use client";
import { useRef, useState } from "react";
import { Button, Icon, buttonClass } from "@fxp/design-system";
import { TROUBLE_LABEL, WISE_OR_REVOLUT } from "@/lib/payment-plan";
import { supportTarget } from "@/lib/support-target";
import type { SupportTarget } from "@/lib/support-target";

/**
 * "Having trouble paying?" (issue #180): a link under the bank details that opens a panel: pay in another currency (opens the switch), pay with Wise or Revolut, then "Email
 * onboarding@futxperform.com" (issue #364: the player has not paid yet, so email, not portal Messages). There is no card option here, or anywhere for players.
 * Issue #438: with `support_messaging` on, the last line is "Message the team", a link to the player's team thread (`support`, from `supportTarget`); no caller builds the mailto itself.
 * Issue #428: the Revolut card is gone, so the Wise or Revolut line is text only ("send to the bank details above"); it is the one place a player reads "Revolut".
 */
export function TroublePanel({ onOtherCurrency, canSwitch, support = supportTarget("player", "gated", false, "payment-trouble"), defaultOpen = false }: { onOtherCurrency: () => void; canSwitch: boolean;
  /** Where "Still stuck?" goes (issue #438); the onboarding email unless the setting is on. */ support?: SupportTarget; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen), panel = useRef<HTMLDivElement>(null);
  return (
    <div className="pay-trouble">
      <button type="button" className="link pay-trouble__toggle" aria-expanded={open} aria-controls="pay-trouble-panel" onClick={() => { setOpen(!open); if (!open) window.setTimeout(() => panel.current?.focus(), 0); }}>{TROUBLE_LABEL}</button>
      {open && (
        <div className="pay-help pay-trouble__panel" id="pay-trouble-panel" ref={panel} tabIndex={-1} aria-label={TROUBLE_LABEL}>
          <ol className="pay-trouble__list">
            {canSwitch && <li><Button variant="secondary" size="small" icon="currency" onClick={onOtherCurrency}>Pay in another currency</Button><span className="pay-help__note">Your bank may charge less to send one of our other currencies.</span></li>}
            <li><p className="pay-trouble__line"><Icon name="bank" size={16} /> {WISE_OR_REVOLUT}</p><span className="pay-help__note">Often at a lower fee.</span></li>
            <li>{support.kind === "thread"
              ? <><a className={buttonClass({ variant: "secondary", size: "small" })} href={support.href}><Icon name="messages" size={16} /> Message the team</a><span className="pay-help__note">Still stuck? Message the team and we'll help.</span></>
              : <><a className={buttonClass({ variant: "secondary", size: "small" })} href={support.href}><Icon name="mail" size={16} /> Email {support.address}</a><span className="pay-help__note">Still stuck? We'll help you by email.</span></>}</li>
          </ol>
        </div>
      )}
    </div>
  );
}
