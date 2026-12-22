import { Icon } from "./icons";
import { cx } from "./utils";

/**
 * One stop. `href` (a link) or `onSelect` (a button) makes the stop itself interactive, at any state, the current one included (the player's journey
 * navigation, issue #171). `locked` stops are never interactive and say "Locked" in place of their state.
 */
export type ProgressStep = { title: string; description?: string; href?: string; onSelect?: () => void; locked?: boolean };
export type ProgressStepState = "complete" | "current" | "upcoming" | "error";

/** The state of each stop: before `current` complete, `current` current (or error), after it upcoming. `current >= steps.length` marks every stop complete. */
export function progressStepStates(count: number, current: number, error = false): ProgressStepState[] {
  return Array.from({ length: count }, (_, index) => index < current ? "complete" : index === current ? (error ? "error" : "current") : "upcoming");
}

const LOCKED_TEXT = "Locked";

export const PROGRESS_STATE_TEXT: Record<ProgressStepState, string> = { complete: "Complete", current: "Current step", upcoming: "Not started", error: "Needs attention" };

/**
 * Progress steps (Untitled UI "icon centered" style): a centred marker per stop joined by a dotted line, the title and a short description under it.
 * Complete stops show a check and a solid line to the next stop; the current stop is ringed; a stop in `error` shows a cross. Below 760px the stops
 * stack vertically with the line running down the left. Every stop states its state in text for assistive technology, and the current one has
 * `aria-current="step"`. `role="list"` keeps list semantics in Safari, which drops them with `list-style:none`.
 *
 * Read-only by default, for a flow that spans pages. A form wizard passes `onSelect`: each stop that `canSelect` allows (never the current one) is then a
 * button, so the player can go back to a finished part. `states` overrides the states worked out from `current` (a part left behind can be complete, in error
 * or not started). `size="compact"` is the form's own bar: smaller markers, no descriptions, and it stays in one row on a phone.
 * Per-stop `href`/`onSelect` (see `ProgressStep`) make that stop a link or button; it then carries `aria-current` itself. `orientation="vertical"` keeps
 * the narrow-screen vertical list at every width (a list in a narrow card, such as the player's journey and sub-step disclosures). The admin Player Detail header uses
 * `ProgressStepsPopover` (issue #413) in place of the old `size="inline"` row.
 */
export function ProgressSteps({ steps, current, error = false, label = "Progress", className, states: given, onSelect, canSelect, size = "default", orientation = "auto" }: {
  steps: readonly ProgressStep[];
  /** Zero-based current stop. `steps.length` (or more) means the whole flow is complete. */
  current: number;
  /** Show the current stop as needing attention (for example, sent back or rejected). */
  error?: boolean;
  label?: string;
  className?: string;
  /** One state per stop, in place of the ones worked out from `current` and `error`. */
  states?: readonly ProgressStepState[];
  /** Makes the stops `canSelect` allows into buttons that call this with the stop's index. */
  onSelect?: (index: number) => void;
  canSelect?: (index: number) => boolean;
  size?: "default" | "compact";
  /** `auto`: a row, a vertical list below 760px. `vertical`: a vertical list at every width. `horizontal`: equal columns at every width; at 640px and below the stops wrap, 3 to a row, instead of scrolling sideways. */
  orientation?: "auto" | "vertical" | "horizontal";
}) {
  const states = given ?? progressStepStates(steps.length, current, error);
  return (
    <ol className={cx("progress-steps", size === "compact" && "progress-steps--compact", orientation === "vertical" && "progress-steps--vertical", orientation === "horizontal" && "progress-steps--horizontal", className)} role="list" aria-label={label}>
      {steps.map((step, index) => {
        const state = states[index];
        const body = <>
          <span className="progress-step__marker" aria-hidden="true">
            {state === "complete" ? <Icon name="check" size={13} weight="bold" /> : state === "error" ? <Icon name="close" size={13} weight="bold" /> : index + 1}
          </span>
          <span className="progress-step__text">
            <span className="progress-step__title">{step.title}<span className="sr-only">, {step.locked ? LOCKED_TEXT : PROGRESS_STATE_TEXT[state]}</span></span>
            {step.description && size === "default" && <span className="progress-step__description">{step.description}</span>}
          </span>
        </>;
        const here = index === current ? "step" as const : undefined;
        const own = !step.locked && (step.href !== undefined || step.onSelect !== undefined);
        const selectable = !own && !step.locked && onSelect && index !== current && (canSelect?.(index) ?? true);
        return (
          <li key={index} className={cx("progress-step", `progress-step--${state}`, step.locked && "progress-step--locked", index > 0 && states[index - 1] === "complete" && "progress-step--after-complete")} aria-current={own ? undefined : here}>
            {own
              ? step.href !== undefined
                ? <a className="progress-step__button" href={step.href} aria-current={here} onClick={step.onSelect}>{body}</a>
                : <button type="button" className="progress-step__button" aria-current={here} onClick={step.onSelect}>{body}</button>
              : selectable ? <button type="button" className="progress-step__button" onClick={() => onSelect(index)}>{body}</button> : body}
          </li>
        );
      })}
    </ol>
  );
}

