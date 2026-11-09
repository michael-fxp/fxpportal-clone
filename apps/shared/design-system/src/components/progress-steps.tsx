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
 * Read-only progress steps for a flow that spans several pages (Untitled UI "icon centered" style): a centred marker per stop joined by a dotted line,
 * the title and a short description under it. Complete stops show a check and a solid line to the next stop; the current stop is ringed; a stop in
 * `error` shows a cross. Below 760px the stops stack vertically with the line running down the left. Every stop states its state in text for
 * assistive technology, and the current one has `aria-current="step"`. `role="list"` keeps list semantics in Safari, which drops them with `list-style:none`.
 */
export function ProgressSteps({ steps, current, error = false, label = "Progress", className }: {
  steps: readonly ProgressStep[];
  /** Zero-based current stop. `steps.length` (or more) means the whole flow is complete. */
  current: number;
  /** Show the current stop as needing attention (for example, sent back or rejected). */
  error?: boolean;
  label?: string;
  className?: string;
}) {
  const states = progressStepStates(steps.length, current, error);
  return (
    <ol className={cx("progress-steps", className)} role="list" aria-label={label}>
      {steps.map((step, index) => {
        const state = states[index];
        return (
          <li key={step.title} className={cx("progress-step", `progress-step--${state}`, index > 0 && states[index - 1] === "complete" && "progress-step--after-complete")} aria-current={state === "current" || state === "error" ? "step" : undefined}>
            <span className="progress-step__marker" aria-hidden="true">
              {state === "complete" ? <Icon name="check" size={13} weight="bold" /> : state === "error" ? <Icon name="close" size={13} weight="bold" /> : index + 1}
            </span>
            <span className="progress-step__text">
              <span className="progress-step__title">{step.title}<span className="sr-only">, {STATE_TEXT[state]}</span></span>
              {step.description && <span className="progress-step__description">{step.description}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
