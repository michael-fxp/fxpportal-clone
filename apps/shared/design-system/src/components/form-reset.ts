"use client";
import { useEffect, useRef } from "react";

/**
 * Radix Switch, Slider and RadioGroup reset themselves with their form and report that as a change. The design system's
 * controls did not call `onChange` on a form reset, so this flags the reset while its event is dispatched (Radix reports
 * synchronously from its own listener) and runs `onReset` first. Callers skip `onChange` while the returned flag is set.
 * The form is found once, on mount, by ancestry (none of these controls takes a `form="id"` attribute).
 */
export function useFormReset(element: { readonly current: { closest(selectors: string): unknown } | null }, onReset?: () => void) {
  const resetting = useRef(false), latest = useRef(onReset);
  latest.current = onReset;
  useEffect(() => {
    const form = element.current?.closest("form");
    if (!(form instanceof HTMLFormElement)) return;
    const reset = () => {
      resetting.current = true;
      latest.current?.();
      setTimeout(() => { resetting.current = false; }, 0);
    };
    form.addEventListener("reset", reset, true);
    return () => form.removeEventListener("reset", reset, true);
  }, [element]);
  return resetting;
}
