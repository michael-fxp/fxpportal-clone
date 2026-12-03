"use client";
import { useEffect, useState } from "react";
import { Alert, Button, DeadlineCountdown, Modal, buttonClass } from "@fxp/design-system";
import { UPGRADE_PROMPT_COPY } from "@/lib/membership";

/**
 * Issue #363 (R2 §5.2): the Two Window upgrade offer for a One Window member, open for 3 days from the delivery of their final highlight video. A banner with a countdown to the
 * close on every player page, and a pop-up the first time the player opens the portal after the offer opened (`popup`). Once it is on screen it claims its one sight
 * (POST /api/player/membership/offer-seen), so a page that only redirects never uses it up. Both lead to Membership,
 * where the request is. From day 4 the server stops rendering both (and refuses a request).
 */
export function UpgradeOfferPrompt({ price, closesAt, popup }: { price: string; closesAt: string; popup: boolean }) {
  const [open, setOpen] = useState(popup), deadlineMs = Date.parse(closesAt);
  // The pop-up is on screen: claim it, so it does not show again (a failed claim only means it may show once more).
  useEffect(() => { if (popup) void fetch(UPGRADE_PROMPT_COPY.seenPath, { method: "POST" }).catch(() => undefined); }, [popup]);
  const countdown = <DeadlineCountdown variant="units" deadlineMs={deadlineMs} label={UPGRADE_PROMPT_COPY.countdown} expiredLabel={UPGRADE_PROMPT_COPY.ended} />;
  const see = <a className={buttonClass({ size: "small" })} href={UPGRADE_PROMPT_COPY.href}>{UPGRADE_PROMPT_COPY.button}</a>;
  return <>
    <div className="upgrade-offer-banner" aria-label={UPGRADE_PROMPT_COPY.label}>
      <Alert tone="info" title={UPGRADE_PROMPT_COPY.title(price)}>{UPGRADE_PROMPT_COPY.line}<div className="upgrade-offer-banner__row">{countdown}{see}</div></Alert>
    </div>
    {open && (
      <Modal open onClose={() => setOpen(false)} title={UPGRADE_PROMPT_COPY.title(price)} description={UPGRADE_PROMPT_COPY.line}
        footer={<><Button type="button" variant="secondary" onClick={() => setOpen(false)}>{UPGRADE_PROMPT_COPY.later}</Button><a className={buttonClass()} href={UPGRADE_PROMPT_COPY.href}>{UPGRADE_PROMPT_COPY.button}</a></>}>
        {countdown}
      </Modal>
    )}
  </>;
}
