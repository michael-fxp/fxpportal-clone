import { createContext } from "react";

/**
 * Where a player's footage form keeps its answers between refreshes (this tab's sessionStorage; see `SubmissionForm`). A draft names the account that
 * wrote it (`FootageDraftOwner`, the signed-in email from the portal shell) and another account never reads it, whatever way it signed in (the sign-in
 * form, a reset link, an invitation). It is also dropped on Sign out and when the sign-in form opens, so it does not linger. Nothing leaves the device.
 */
export const FOOTAGE_DRAFT_KEY = "fxp.footage.draft";

export function clearFootageDraft() {
  try { window.sessionStorage.removeItem(FOOTAGE_DRAFT_KEY); } catch { /* storage blocked: there is no draft to drop */ }
}

/** The signed-in account the footage draft belongs to (the portal shell's email); "" outside the shell, where no draft is kept. */
export const FootageDraftOwner = createContext("");
