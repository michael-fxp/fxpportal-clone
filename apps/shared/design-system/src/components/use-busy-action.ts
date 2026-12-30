"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { topLoader } from "./top-loader";

/** What an action answers: nothing when its work is over and the screen shows the result, or `"leaving"` when it started a page change (a full load or a router push). */
export type BusyOutcome = void | "leaving";
type Phase = "idle" | "busy" | "leaving";

const focused = () => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);

/**
 * Issue #898: the one way a button does work. `run(work)` turns `busy` on at once and holds the top loading bar until `work` ends; a second press while it runs does nothing,
 * with no wait for a re-render, so two fast presses send one request. Pass `busy` to the button (`Button busy` or `loading`, `AuthAction loading`, `FormActions busy`,
 * `WizardActions busy`, `ConfirmModal busy`, `ReasonModal busy`) and to the fields that must wait.
 *
 * `work` ends in one of two ways. It returns nothing: the button is usable again, so await whatever redraws the screen first (a reload of the data, the router's `refreshed()`).
 * It returns `"leaving"` after it started a page change: the button stays off and the bar stays on until the next page shows (`leaving` is then true, for a label such as
 * "Opening your portal…"). It turns on again only when this page is shown again: the next page kept this component, or the browser's Back restored the page.
 *
 * Focus: a pressed button keeps it (the buttons above use `aria-disabled`). When the focus was lost while the action ran (Enter in a field that then turned off), it goes back
 * to where it was once the action ends.
 */
export function useBusyAction() {
  const [phase, setPhase] = useState<Phase>("idle");
  const at = useRef<Phase>("idle"), pressed = useRef<HTMLElement | null>(null);
  const settle = useCallback(() => { at.current = "idle"; setPhase("idle"); }, []);
  useEffect(() => topLoader.onArrive(() => { if (at.current === "leaving") settle(); }), [settle]);
  useEffect(() => {
    if (phase !== "idle") return;
    const from = pressed.current;
    pressed.current = null;
    if (from?.isConnected && !focused()) from.focus();
  }, [phase]);
  const run = useCallback(async (work: () => BusyOutcome | Promise<BusyOutcome>) => {
    if (at.current !== "idle") return;
    at.current = "busy"; pressed.current = focused();
    const release = topLoader.hold();
    setPhase("busy");
    let leaving = false;
    try { leaving = (await work()) === "leaving"; }
    finally {
      // The page change takes the bar over before the hold is released, so the bar does not blink between them.
      if (leaving) { at.current = "leaving"; setPhase("leaving"); topLoader.start(); } else settle();
      release();
    }
  }, [settle]);
  return { busy: phase !== "idle", leaving: phase === "leaving", run };
}
