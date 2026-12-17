"use client";
import { useState } from "react";
import { Alert, Button, HomeGreeting, PlayerShell, StartChoice } from "@fxp/design-system";
import { GUARDIAN_ENTRY_COPY } from "@/lib/portal-context";
import type { GuardianChild } from "@/lib/portal-context";

/**
 * Issue #605: /parent for a guardian with no child to open yet. Two or more linked children and none picked: a picker (each child opens the portal for them: the route checks the
 * link and sets the HttpOnly cookie). No linked child: the empty state. Both keep Sign out, in the player look (no admin shell).
 */
export function GuardianEntry({ parentName, items }: { parentName: string; items: readonly GuardianChild[] }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function signOut() {
    setBusy(true);
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
    location.assign("/login");
  }
  async function choose(childId: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/parent/active-child", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ childId }) });
      if (response.ok) { location.assign("/player/home"); return; }
    } catch { /* the message below */ }
    setError(GUARDIAN_ENTRY_COPY.failed); setBusy(false);
  }
  const signOutButton = <Button variant="secondary" size="small" disabled={busy} onClick={() => void signOut()}>{GUARDIAN_ENTRY_COPY.signOut}</Button>;
  return (
    <PlayerShell name={parentName} card={false} actions={signOutButton} className="parent-page">
      <div className="fxp-stack">
        <HomeGreeting greeting={GUARDIAN_ENTRY_COPY.greeting} name={parentName} />
        {items.length ? (
          <>
            <p className="muted">{GUARDIAN_ENTRY_COPY.pickLine}</p>
            {error && <Alert tone="error" title="Not opened">{error}</Alert>}
            <StartChoice label={GUARDIAN_ENTRY_COPY.pickLabel} options={items.map(child => ({ value: child.id, title: child.name, icon: "user" as const, disabled: busy }))} onChoose={id => void choose(id)} />
          </>
        ) : <p className="muted">{GUARDIAN_ENTRY_COPY.noChild}</p>}
      </div>
    </PlayerShell>
  );
}
