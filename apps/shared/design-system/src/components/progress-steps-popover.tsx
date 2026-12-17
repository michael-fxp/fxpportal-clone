"use client";
import { useEffect, useId, useReducer, useRef } from "react";
import type { FocusEvent, KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { Figure } from "./figure";
import { progressStepStates } from "./progress-steps";
import type { ProgressStep, ProgressStepState } from "./progress-steps";
import { ProgressStepsPanel, STEPS_POPOVER_CLOSE_DELAY, progressChipSummary, stepsPopoverReducer } from "./progress-steps-panel";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { cx } from "./utils";

/**
 * Issue #413: a compact progress chip for a flow that spans pages (the admin Player Detail header): one segment per stop (complete, current, upcoming, error), the
 * current stop's title and "2/6". Its popover (Radix, portalled, so a scrolling or clipped parent cannot cut it off, and themed by `usePortalTheme`) lists every stop.
 * It opens on hover, keyboard focus and click; Escape, an outside click or Tab out close it, and Escape returns focus to the chip. A click pins it open and moves focus
 * into it, so a screen reader reads the list; hover and focus open it without moving focus. The chip's accessible name says the step in words
 * ("Payment · 2/6, onboarding progress step 2 of 6").
 */
export function ProgressStepsPopover({ steps, current, states: given, error = false, label = "Onboarding progress", heading = "Pathway", className }: {
  steps: readonly ProgressStep[];
  /** Zero-based current stop; `steps.length` or more: every stop complete. */
  current: number;
  /** One state per stop, in place of the ones worked out from `current` and `error`. */
  states?: readonly ProgressStepState[];
  error?: boolean;
  /** The start of the chip's accessible name. */
  label?: string;
  /** The popover's heading. */
  heading?: string;
  className?: string;
}) {
  const states = given ?? progressStepStates(steps.length, current, error);
  const summary = progressChipSummary(steps, current, states, label);
  const [state, send] = useReducer(stepsPopoverReducer, { open: false, pinned: false });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentRef = useRef<HTMLDivElement>(null), triggerRef = useRef<HTMLButtonElement>(null);
  // Escape puts focus back on the chip; that focus must not open it again.
  const returning = useRef(false);
  const headingId = useId();
  const cancel = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  const enter = (event: PointerEvent) => { if (event.pointerType !== "mouse") return; cancel(); send("enter"); };
  const leave = (event: PointerEvent) => { if (event.pointerType !== "mouse") return; cancel(); timer.current = setTimeout(() => { timer.current = null; send("leave"); }, STEPS_POPOVER_CLOSE_DELAY); };
  useEffect(() => cancel, []);
  useEffect(() => {
    if (state.open && state.pinned) {
      const frame = requestAnimationFrame(() => { if (!contentRef.current?.contains(document.activeElement)) contentRef.current?.focus(); });
      return () => cancelAnimationFrame(frame);
    }
  }, [state.open, state.pinned]);
  const close = () => { cancel(); send("dismiss"); };
  return (
    <Popover open={state.open} onOpenChange={open => { if (!open) close(); }}>
      <PopoverTrigger asChild>
        <button ref={triggerRef} type="button" className={cx("ds-steps-chip", className)} aria-label={summary.ariaLabel} data-pinned={state.pinned || undefined}
          onPointerEnter={enter} onPointerLeave={leave}
          onFocus={() => { if (returning.current) { returning.current = false; return; } send("focus"); }}
          onBlur={(event: FocusEvent) => { if (!contentRef.current?.contains(event.relatedTarget as Node | null)) send("blur"); }}
          onClick={(event: MouseEvent) => { event.preventDefault(); cancel(); send("click"); }}>
          <span className="ds-steps-chip__bar" aria-hidden="true">
            {states.map((stepState, index) => <span key={index} className="ds-steps-chip__segment" data-state={stepState} />)}
          </span>
          <span className="ds-steps-chip__title">{summary.title}</span>
          <span className="ds-steps-chip__count"><Figure>{summary.count}</Figure></span>
        </button>
      </PopoverTrigger>
      <PopoverContent ref={contentRef} className="ds-steps-popover" side="bottom" align="start" sideOffset={6} collisionPadding={12} tabIndex={-1} aria-labelledby={headingId}
        onPointerEnter={enter} onPointerLeave={leave}
        onOpenAutoFocus={event => event.preventDefault()}
        onCloseAutoFocus={event => { if (document.activeElement === document.body || contentRef.current?.contains(document.activeElement)) returning.current = true; else event.preventDefault(); setTimeout(() => { returning.current = false; }, 0); }}
        onKeyDown={(event: KeyboardEvent) => { if (event.key === "Tab") { event.preventDefault(); returning.current = true; close(); triggerRef.current?.focus(); } }}>
        <ProgressStepsPanel steps={steps} current={current} states={states} heading={heading} headingId={headingId} />
      </PopoverContent>
    </Popover>
  );
}
