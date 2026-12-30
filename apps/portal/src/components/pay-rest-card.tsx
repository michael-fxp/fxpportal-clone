"use client";
import { useState } from "react";
import { Alert, Button, Item } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { PAY_HREF, SECOND_PAY_HREF } from "@/lib/payment-target";
import { useRouter } from "@/lib/router";
import type { PayRest } from "@/server/pay-early";

const FAILED = "That did not work. Try again.";

/** Issue #762: the small card on Home for a split or Custom plan with money left. The button records the choice to pay early, then opens the payment step. */
export function PayRestCard({ pay }: { pay: PayRest | null }) {
  return pay ? <Card pay={pay} /> : null;
}

/** Records the choice to pay early (nothing to record when the payment is asked for already), so the payment step shows the payment, then opens it. */
function usePayEarly(open: () => void) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function choose() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/player/payment/pay-early", { method: "POST" });
      // Busy stays on while the payment step loads.
      if (response.ok) { open(); return; }
      setError(await failureMessage(response, FAILED));
    } catch { setError(FAILED); }
    setBusy(false);
  }
  return { busy, error, choose };
}

function Card({ pay }: { pay: PayRest }) {
  const router = useRouter(), { busy, error, choose } = usePayEarly(() => router.push(PAY_HREF));
  return (
    <div className="fxp-stack">
      <Item variant="outline" icon="wallet" description={pay.line} actions={pay.button && <Button type="button" variant={pay.variant} size="small" loading={busy} onClick={() => void choose()}>{pay.button}</Button>} />
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

/**
 * Issue #897: a Split's second payment under the locked Shortlist form, on Home, the video step and the form's page. Before the video is approved the payment step hides that payment
 * unless the player chose to pay early, so its button records the choice as the card above does.
 */
export function PaySecondItem({ title, description, button }: { title: string; description?: string; button: string | null }) {
  const { busy, error, choose } = usePayEarly(() => window.location.assign(SECOND_PAY_HREF));
  return (
    <div className="fxp-stack">
      <Item variant="outline" tone="warning" icon="wallet" title={title} description={description} actions={button && <Button type="button" size="small" loading={busy} onClick={() => void choose()}>{button}</Button>} />
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
