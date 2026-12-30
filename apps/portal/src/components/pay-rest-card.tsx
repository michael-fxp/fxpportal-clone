"use client";
import { useState } from "react";
import { Alert, Button, Item } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { useRouter } from "@/lib/router";
import type { PayRest } from "@/server/pay-early";

const PAY_STEP = "/player/home?step=onboarding";
const FAILED = "That did not work. Try again.";

/** Issue #762: the small card on Home for a split or Custom plan with money left. The button records the choice to pay early, then opens the payment step. */
export function PayRestCard({ pay }: { pay: PayRest | null }) {
  return pay ? <Card pay={pay} /> : null;
}

function Card({ pay }: { pay: PayRest }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function choose() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/player/payment/pay-early", { method: "POST" });
      // Busy stays on while the payment step loads.
      if (response.ok) { router.push(PAY_STEP); return; }
      setError(await failureMessage(response, FAILED));
    } catch { setError(FAILED); }
    setBusy(false);
  }
  return (
    <div className="fxp-stack">
      <Item variant="outline" icon="wallet" description={pay.line} actions={pay.button && <Button type="button" variant={pay.variant} size="small" loading={busy} onClick={() => void choose()}>{pay.button}</Button>} />
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
