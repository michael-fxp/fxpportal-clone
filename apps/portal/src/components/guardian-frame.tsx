"use client";
import { useState } from "react";
import { GuardianBanner, useToast } from "@fxp/design-system";
import { installActiveChildHeader } from "@/lib/active-child-header";
import { GUARDIAN_ENTRY_COPY, guardianBannerLine } from "@/lib/portal-context";
import type { GuardianChild } from "@/lib/portal-context";

/** What the `(app)` layout hands the player's frame while a guardian acts for a child (`GuardianFrame` in server/app-gate.ts, without the server types). */
export type GuardianBannerFrame = { childName: string; choices: readonly GuardianChild[]; activeId: string };

/**
 * Issue #605: the banner of the player's frame, "Acting as Guardian for <child>", with the child switcher when the guardian has two or more linked children. A switch posts the
 * choice (the route checks the link and sets the HttpOnly cookie) and reloads the page, so every `/player/*` view is read again for the new child.
 * It also tells the browser which child this page shows, so every write the page sends names that child (`installActiveChildHeader`): a switch in another tab then refuses this tab's
 * writes (409, "Reload the page") instead of landing them on the other child. Installed while rendering, not in an effect, because the page's own effects run before this one's.
 */
export function GuardianFrameBanner({ frame }: { frame: GuardianBannerFrame }) {
  const [busy, setBusy] = useState(false), { toast } = useToast();
  if (typeof window !== "undefined") installActiveChildHeader(frame.activeId);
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
