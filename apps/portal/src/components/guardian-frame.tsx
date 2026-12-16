"use client";
import { useState } from "react";
import { GuardianBanner, useToast } from "@fxp/design-system";
import { GUARDIAN_ENTRY_COPY, guardianBannerLine } from "@/lib/portal-context";
import type { GuardianChild } from "@/lib/portal-context";

/** What the `(app)` layout hands the player's frame while a guardian acts for a child (`GuardianFrame` in server/app-gate.ts, without the server types). */
export type GuardianBannerFrame = { childName: string; choices: readonly GuardianChild[]; activeId: string };

/**
 * Issue #605: the banner of the player's frame, "Acting as Guardian for <child>", with the child switcher when the guardian has two or more linked children. A switch posts the
 * choice (the route checks the link and sets the HttpOnly cookie) and reloads the page, so every `/player/*` view is read again for the new child.
 */
export function GuardianFrameBanner({ frame }: { frame: GuardianBannerFrame }) {
  const [busy, setBusy] = useState(false), { toast } = useToast();
  async function switchTo(childId: string) {
    if (childId === frame.activeId) return;
    setBusy(true);
    try {
      const response = await fetch("/api/parent/active-child", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ childId }) });
      if (response.ok) { location.reload(); return; }
    } catch { /* the message below */ }
    toast(GUARDIAN_ENTRY_COPY.failed, { tone: "error" });
    setBusy(false);
  }
  return <GuardianBanner line={guardianBannerLine(frame.childName)} choices={frame.choices} activeId={frame.activeId} onSwitch={id => void switchTo(id)} busy={busy} />;
}
