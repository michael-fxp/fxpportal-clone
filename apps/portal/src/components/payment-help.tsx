"use client";
import { useRef, useState } from "react";
import { Button, CopyValue, Icon, buttonClass } from "@fxp/design-system";
import { REVOLUT_APP_URL, REVOLUT_SAFETY_LINE, REVOLUT_TITLE, REVOLUT_WEB_URL, TROUBLE_LABEL } from "@/lib/payment-plan";
import { EMAIL_SUPPORT_ADDRESS } from "@/lib/email-layout";

/**
 * "Have Revolut? Pay instantly." (issue #180): copy buttons for the FXP Revolut tag, the amount in the currency the player chose and the reference, an "Open Revolut" button that opens
 * the app (revolut://) and falls back to Revolut's site when no app took it, and the safety line verbatim. No Revolut payment link and no checkout: the player sends the money in their
 * own app. The app link needs a check on a real phone (iOS and Android) before go-live.
 */
export function RevolutCard({ tag, amount, reference, id = "pay-revolut" }: { tag: string; amount: string; reference: string; id?: string }) {
  function open() {
    // The app opens and the page goes to the background; when nothing took the link the page is still visible after a moment, so Revolut's site opens instead.
    const timer = window.setTimeout(() => { if (document.visibilityState === "visible") window.location.assign(REVOLUT_WEB_URL); }, 1500);
    const stop = () => { if (document.visibilityState === "hidden") { window.clearTimeout(timer); document.removeEventListener("visibilitychange", stop); } };
    document.addEventListener("visibilitychange", stop);
  }
  return (
    <section className="pay-help pay-help--revolut" id={id} aria-labelledby={`${id}-title`} tabIndex={-1}>
      <h3 className="pay-help__title" id={`${id}-title`}><Icon name="bolt" size={18} /> {REVOLUT_TITLE}</h3>
      <dl className="pay-help__rows">
        <div><dt>Revolut tag</dt><dd><CopyValue value={tag} label="Revolut tag" /></dd></div>
        <div><dt>Amount</dt><dd><CopyValue value={amount} label="amount" kind="amount" /></dd></div>
        <div><dt>Reference</dt><dd><CopyValue value={reference} label="payment reference" /></dd></div>
      </dl>
      <a className={buttonClass({ variant: "secondary" })} href={REVOLUT_APP_URL} onClick={open}>Open Revolut</a>
      <p className="pay-help__note">{REVOLUT_SAFETY_LINE}</p>
    </section>
  );
}

/**
 * "Having trouble paying?" (issue #180): a link under the bank details that opens a panel: pay in another currency (opens the switch), pay with Wise or Revolut (goes to the Revolut
 * card), then "Email onboarding@futxperform.com" (issue #364: the player has not paid yet, so email, not portal Messages). There is no card option here, or anywhere for players.
 */
export function TroublePanel({ onOtherCurrency, revolutId = "pay-revolut", canSwitch }: { onOtherCurrency: () => void; revolutId?: string; canSwitch: boolean }) {
  const [open, setOpen] = useState(false), panel = useRef<HTMLDivElement>(null);
  function toRevolut() {
    const target = document.getElementById(revolutId);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
    target?.focus({ preventScroll: true });
  }
  return (
    <div className="pay-trouble">
      <button type="button" className="link pay-trouble__toggle" aria-expanded={open} aria-controls="pay-trouble-panel" onClick={() => { setOpen(!open); if (!open) window.setTimeout(() => panel.current?.focus(), 0); }}>{TROUBLE_LABEL}</button>
      {open && (
        <div className="pay-help pay-trouble__panel" id="pay-trouble-panel" ref={panel} tabIndex={-1} aria-label={TROUBLE_LABEL}>
          <ol className="pay-trouble__list">
            {canSwitch && <li><Button variant="secondary" size="small" icon="currency" onClick={onOtherCurrency}>Pay in another currency</Button><span className="pay-help__note">Your bank may charge less to send one of our other currencies.</span></li>}
            <li><Button variant="secondary" size="small" icon="bolt" onClick={toRevolut}>Pay with Wise or Revolut</Button><span className="pay-help__note">Wise and Revolut send to the bank details above, often at a lower fee.</span></li>
            <li><a className={buttonClass({ variant: "secondary", size: "small" })} href={`mailto:${EMAIL_SUPPORT_ADDRESS}`}><Icon name="mail" size={16} /> Email {EMAIL_SUPPORT_ADDRESS}</a><span className="pay-help__note">Still stuck? We'll help you by email.</span></li>
          </ol>
        </div>
      )}
    </div>
  );
}
