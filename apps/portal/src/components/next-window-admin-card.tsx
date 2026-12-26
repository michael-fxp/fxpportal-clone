"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { ActionStack, Alert, Button, Card, FormField, Input, Select } from "@fxp/design-system";
import { euroText } from "@/lib/ghl-balance";
import { NEXT_WINDOW_PRICE_ERROR, NEXT_WINDOW_PRICE_MAX_MINOR, NEXT_WINDOW_PRICE_MINOR, SIGNED_STAGE, nextWindowCard, nextWindowOffer } from "@/lib/next-window";
import type { PlacedSetting } from "@/lib/next-window";
import { minorToDecimal, parseMinor } from "@/lib/payments";
import type { AdminNextWindow } from "@/server/next-window";

const FAILED = "The next window could not be saved. Try again.";
const amount = (minor: number | null) => (minor === null ? "" : minorToDecimal(minor));

/**
 * Issue #794: the admin's "Next window" card on /players/<contact id>: whether the player counts as placed, and their own price. "The player sees" is the button for what is saved.
 * Only what changed is sent. The stage does not move and the player is not notified.
 */
export function NextWindowAdminCard({ contactId, current }: { contactId: string; current: AdminNextWindow }) {
  const router = useRouter();
  const [saved, setSaved] = useState(current), [placed, setPlaced] = useState<PlacedSetting>(current.placed), [price, setPrice] = useState(amount(current.priceMinor));
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState(false);
  // The stage is set on another card of this page, so it comes from the page, not from the last save.
  const shown = nextWindowCard(nextWindowOffer(saved, current.stage));
  const parsed = price.trim() ? parseMinor(price) : null, badPrice = parsed === undefined || (parsed !== null && parsed > NEXT_WINDOW_PRICE_MAX_MINOR);
  const change = { ...(placed === saved.placed ? {} : { placed }), ...(badPrice || parsed === saved.priceMinor ? {} : { priceMinor: parsed }) };
  async function save() {
    setBusy(true); setError(""); setDone(false);
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}/next-window`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(change) });
      const body = await response.json().catch(() => ({})) as AdminNextWindow & { error?: string };
      if (!response.ok) setError(body.error ?? FAILED);
      else { setSaved(body); setPlaced(body.placed); setPrice(amount(body.priceMinor)); setDone(true); router.refresh(); }
    } catch { setError(FAILED); }
    finally { setBusy(false); }
  }
  return (
    <Card>
      <h2 className="section-title">Next window</h2>
      <p>Once Completed, the player sees: {shown.label}, {shown.price ?? "no price"}.</p>
      <FormField label="Placed" help="Changes the button only. The stage stays as it is and the player is not notified.">
        <Select value={placed} onChange={event => { setPlaced(event.target.value as PlacedSetting); setDone(false); }} disabled={busy}>
          <option value="stage">Follow the stage ({current.stage === SIGNED_STAGE ? "Signed: placed" : "not Signed: not placed"})</option>
          <option value="placed">Placed</option>
          <option value="not_placed">Not placed</option>
        </Select>
      </FormField>
      <FormField label="Price for this player (€)" help={`Empty: ${euroText(NEXT_WINDOW_PRICE_MINOR)} when placed, no price when not placed.`} error={badPrice ? NEXT_WINDOW_PRICE_ERROR : ""}>
        <Input inputMode="decimal" autoComplete="off" maxLength={16} value={price} onChange={event => { setPrice(event.target.value); setDone(false); }} disabled={busy} />
      </FormField>
      <ActionStack notice={error ? <Alert tone="error">{error}</Alert> : done ? <Alert tone="success">Next window saved.</Alert> : undefined}>
        <Button type="button" onClick={() => void save()} loading={busy} disabled={busy || badPrice || !Object.keys(change).length}>Save next window</Button>
      </ActionStack>
    </Card>
  );
}
