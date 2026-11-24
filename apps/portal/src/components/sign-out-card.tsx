"use client";
import { useState } from "react";
import { Button, Card } from "@fxp/design-system";
import { clearFootageDraft } from "@/lib/footage-draft";

/** Settings "Sign out" card for the player frame (issue #171): the account menu at the top right is gone, so Sign out lives here. Clears the footage draft first, as the menu did. */
export function SignOutCard() {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    clearFootageDraft();
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    location.assign("/login");
  }
  return (
    <Card className="settings-sign-out-card">
      <h2>Sign out</h2>
      <p className="muted">Sign out of the portal on this device.</p>
      <div><Button type="button" variant="secondary" loading={busy} disabled={busy} onClick={() => void signOut()}>Sign out</Button></div>
    </Card>
  );
}
