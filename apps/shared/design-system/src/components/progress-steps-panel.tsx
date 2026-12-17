import { Figure } from "./figure";
import { Icon } from "./icons";
import type { ProgressStep, ProgressStepState } from "./progress-steps";
import { cx } from "./utils";

// Issue #413: the plain (server-safe) parts of ProgressStepsPopover: the chip summary, the open-state rules and the popover body.

/** Each stop's state in the popover list, in words (never colour alone). */
export const STEPS_POPOVER_STATE_TEXT: Record<ProgressStepState, string> = { complete: "Done", current: "Active", upcoming: "Next", error: "Needs attention" };

/** How long the popover stays open after the pointer leaves the chip or the popover, so the pointer can cross the gap between them. */
export const STEPS_POPOVER_CLOSE_DELAY = 150;

/** What the chip shows and says: the step it points at (the current one, or the last when every step is complete), "2/6" and the accessible name. */
export function progressChipSummary(steps: readonly ProgressStep[], current: number, states: readonly ProgressStepState[], label = "Onboarding progress") {
  const total = steps.length, done = total > 0 && current >= total;
  const index = Math.max(0, Math.min(current, total - 1)), step = steps[index];
  const count = `${done ? total : Math.min(current + 1, total)}/${total}`;
  if (!step) return { title: "", count: "0/0", ariaLabel: `${label}: no steps` };
  // WCAG 2.5.3: the name starts with the visible text ("Payment · 2/6"), so a voice user can say what they see.
  const name = /^.[a-z]/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label;
  if (done) return { title: "Complete", count, ariaLabel: `Complete \u00b7 ${count}, ${name}: all ${total} steps complete` };
  const attention = states[index] === "error" ? ", needs attention" : "";
  return { title: step.title, count, ariaLabel: `${step.title} \u00b7 ${count}, ${name} step ${index + 1} of ${total}${attention}` };
}

/** The popover's open state. `pinned`: opened by a click (or Enter / Space), so it stays open when the pointer leaves; a second click closes it. */
export type StepsPopoverState = { open: boolean; pinned: boolean };
/** `enter`/`leave`: the pointer entered the chip or the popover, or left both (after the close delay). `focus`/`blur`: keyboard focus on or off the chip. `dismiss`: Escape, an outside click or Tab out. */
export type StepsPopoverEvent = "enter" | "leave" | "focus" | "blur" | "click" | "dismiss";

/**
 * Hover, focus and click without fighting each other: hover or focus opens it (not pinned), a click pins it open, so a hover-open then a click keeps it open instead of
 * toggling it shut; a click on a pinned popover closes it. Leaving or blurring closes it only when it is not pinned. Escape, an outside click or Tab out always close it.
 */
export function stepsPopoverReducer(state: StepsPopoverState, event: StepsPopoverEvent): StepsPopoverState {
  switch (event) {
    case "enter": case "focus": return state.open ? state : { open: true, pinned: false };
    case "leave": case "blur": return state.pinned ? state : { open: false, pinned: false };
    case "click": return state.open && state.pinned ? { open: false, pinned: false } : { open: true, pinned: true };
    case "dismiss": return { open: false, pinned: false };
  }
}

/** The popover body: "Pathway" and the count, then each stop with its marker (check done, number active, dot next, cross needs attention), title, state and description. */
export function ProgressStepsPanel({ steps, current, states, heading = "Pathway", headingId }: { steps: readonly ProgressStep[]; current: number; states: readonly ProgressStepState[]; heading?: string; /** The heading's id, so the popover is labelled by it. */ headingId?: string }) {
  const { count } = progressChipSummary(steps, current, states);
  return (
    <>
      <div className="ds-steps-popover__head"><span id={headingId} className="ds-steps-popover__heading">{heading}</span><span className="ds-steps-popover__count"><Figure>{count}</Figure></span></div>
      <ol className="ds-steps-popover__list" role="list">
        {steps.map((step, index) => {
          const state = states[index] ?? "upcoming";
          return (
            <li key={index} className={cx("ds-steps-popover__step", `ds-steps-popover__step--${state}`)} aria-current={index === current ? "step" : undefined}>
              <span className="ds-steps-popover__marker" aria-hidden="true">
                {state === "complete" ? <Icon name="check" size={12} weight="bold" /> : state === "error" ? <Icon name="close" size={12} weight="bold" /> : state === "current" ? <Figure>{index + 1}</Figure> : <span className="ds-steps-popover__dot" />}
              </span>
              <span className="ds-steps-popover__text">
                <span className="ds-steps-popover__row"><span className="ds-steps-popover__title">{step.title}</span><span className="ds-steps-popover__state">{STEPS_POPOVER_STATE_TEXT[state]}</span></span>
                {step.description && <span className="ds-steps-popover__description">{step.description}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
}
