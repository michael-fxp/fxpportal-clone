import { Icon } from "./icons";
import { cx } from "./utils";

export type ProgressStep = { title: string; description?: string };
export type ProgressStepState = "complete" | "current" | "upcoming" | "error";

/** The state of each stop: before `current` complete, `current` current (or error), after it upcoming. `current >= steps.length` marks every stop complete. */
export function progressStepStates(count: number, current: number, error = false): ProgressStepState[] {
  return Array.from({ length: count }, (_, index) => index < current ? "complete" : index === current ? (error ? "error" : "current") : "upcoming");
}

const STATE_TEXT: Record<ProgressStepState, string> = { complete: "Complete", current: "Current step", upcoming: "Not started", error: "Needs attention" };

/**
 * Progress steps (Untitled UI "icon centered" style): a centred marker per stop joined by a dotted line, the title and a short description under it.
 * Complete stops show a check and a solid line to the next stop; the current stop is ringed; a stop in `error` shows a cross. Below 760px the stops
 * stack vertically with the line running down the left. Every stop states its state in text for assistive technology, and the current one has
 * `aria-current="step"`. `role="list"` keeps list semantics in Safari, which drops them with `list-style:none`.
 *
 * Read-only by default, for a flow that spans pages. A form wizard passes `onSelect`: each stop that `canSelect` allows (never the current one) is then a
 * button, so the player can go back to a finished part. `states` overrides the states worked out from `current` (a part left behind can be complete, in error
 * or not started). `size="compact"` is the form's own bar: smaller markers, no descriptions, and it stays in one row on a phone.
 */
export function ProgressSteps({ steps, current, error = false, label = "Progress", className, states: given, onSelect, canSelect, size = "default" }: {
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
}) {
  const states = given ?? progressStepStates(steps.length, current, error);
  return (
    <ol className={cx("progress-steps", size === "compact" && "progress-steps--compact", className)} role="list" aria-label={label}>
      {steps.map((step, index) => {
        const state = states[index];
        const body = <>
          <span className="progress-step__marker" aria-hidden="true">
            {state === "complete" ? <Icon name="check" size={13} weight="bold" /> : state === "error" ? <Icon name="close" size={13} weight="bold" /> : index + 1}
          </span>
          <span className="progress-step__text">
            <span className="progress-step__title">{step.title}<span className="sr-only">, {STATE_TEXT[state]}</span></span>
            {step.description && size !== "compact" && <span className="progress-step__description">{step.description}</span>}
          </span>
        </>;
        const selectable = onSelect && index !== current && (canSelect?.(index) ?? true);
        return (
          <li key={index} className={cx("progress-step", `progress-step--${state}`, index > 0 && states[index - 1] === "complete" && "progress-step--after-complete")} aria-current={index === current ? "step" : undefined}>
            {selectable ? <button type="button" className="progress-step__button" onClick={() => onSelect(index)}>{body}</button> : body}
          </li>
        );
      })}
    </ol>
  );
}
