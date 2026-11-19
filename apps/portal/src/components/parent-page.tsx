"use client";
import { useState } from "react";
import { Button, PropertyList, PropertyRow } from "@fxp/design-system";
import type { ParentChild } from "@/server/parent-accounts";

/** The parent's read-only list (plan 0109): one row per linked child with the step-1 status line the player sees, and Sign out. */
export function ParentPage({ items }: { items: ParentChild[] }) {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
    location.assign("/login");
  }
  return (
    <div className="fxp-stack">
      {items.length
        ? <PropertyList aria-label="Your children" labelWidth={160}>{items.map((item, index) => <PropertyRow key={`${item.name}-${index}`} label={item.name}>Step 1: {item.statusText}</PropertyRow>)}</PropertyList>
        : <p className="muted">No player is linked to your login yet. Contact the FUTXPERFORM team.</p>}
      <Button variant="secondary" disabled={busy} onClick={() => void signOut()}>Sign out</Button>
    </div>
  );
}
