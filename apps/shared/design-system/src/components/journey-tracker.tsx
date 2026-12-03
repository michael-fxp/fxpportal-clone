import type { CSSProperties } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";

/** A top-level step: `done` (a tick), `current` (highlighted), `verifying` (sent, the team checks it: a clock, not a tick) or `upcoming` (greyed out). */
export type JourneyStepState = "done" | "current" | "verifying" | "upcoming";
export type JourneyStep = {
  id: string; title: string; state: JourneyStepState;
  /** A short word under the title, such as "Verifying". */
  note?: string;
  /** Makes the stop a button (never on an upcoming step). */
  onSelect?: () => void;
};
/** A sub-step of the current step: `done`, `current` (the player's turn), `team` (with the team), `error` (needs a change) or `upcoming`. */
export type JourneySubStepState = "done" | "current" | "team" | "error" | "upcoming";
export type JourneySubStep = { key: string; title: string; detail?: string; state: JourneySubStepState; onSelect?: () => void };

const STEP_TEXT: Record<JourneyStepState, string> = { done: "Done", current: "Current step", verifying: "Verifying", upcoming: "Not started" };
const SUB_TEXT: Record<JourneySubStepState, string> = { done: "Done", current: "Your turn", team: "With the team", error: "Needs a change", upcoming: "Not started" };

function StepMarker({ state, number }: { state: JourneyStepState; number: number }) {
  return (
    <span className="ds-journey__marker" aria-hidden="true">
      {state === "done" ? <Icon name="check" size={14} weight="bold" /> : state === "verifying" ? <Icon name="clock" size={14} weight="bold" /> : number}
    </span>
  );
}
function SubMarker({ state }: { state: JourneySubStepState }) {
  return (
    <span className="ds-journey__sub-marker" aria-hidden="true">
      {state === "done" ? <Icon name="check-circle" size={18} weight="fill" /> : state === "team" ? <Icon name="clock" size={18} /> : state === "error" ? <Icon name="warning" size={18} weight="fill" />
        : state === "current" ? <span className="ds-journey__dot" /> : <Icon name="circle-dashed" size={18} />}
    </span>
  );
}

/**
 * The player's one journey tracker (issue #368, R2 §8), replacing the journey strip and the CV, video, footage and payment steppers on player pages.
 * One row of stops (mobile first: all six fit at 375px, the titles wrap under their markers): a done step shows a tick, the current step is highlighted and has
 * `aria-current="step"`, a step the team is verifying shows a clock and its `note`, a later step is greyed out. Under the row, only the current step: "Step N of M",
 * its title and its sub-steps (`subSteps`, which may run at the same time, such as the CV and the footage). Done, current and verifying stops with `onSelect` are buttons,
 * and so are sub-steps with `onSelect`. Every stop and sub-step states its state in text for assistive technology. With every step done, no current block shows.
 */
export function JourneyTracker({ steps, subSteps = [], label = "Your journey", className }: { steps: readonly JourneyStep[]; subSteps?: readonly JourneySubStep[]; label?: string; className?: string }) {
  const at = steps.findIndex(step => step.state === "current"), current = at >= 0 ? steps[at] : undefined;
  return (
    <nav className={cx("ds-journey", className)} aria-label={label}>
      <ol className="ds-journey__steps" role="list" style={{ "--journey-count": steps.length } as CSSProperties}>
        {steps.map((step, index) => {
          const body = <>
            <StepMarker state={step.state} number={index + 1} />
            <span className="ds-journey__title">{step.title}<span className="sr-only">, {STEP_TEXT[step.state]}</span></span>
            {step.note && <span className="ds-journey__note" aria-hidden="true">{step.note}</span>}
          </>;
          const here = step.state === "current" ? "step" as const : undefined;
          return (
            <li key={step.id} className={cx("ds-journey__step", index > 0 && steps[index - 1].state === "done" && "ds-journey__step--after-done")} data-state={step.state}>
              {step.onSelect && step.state !== "upcoming"
                ? <button type="button" className="ds-journey__stop" aria-current={here} onClick={step.onSelect}>{body}</button>
                : <span className="ds-journey__stop" aria-current={here}>{body}</span>}
            </li>
          );
        })}
      </ol>
      {current && (
        <div className="ds-journey__now">
          <p className="ds-journey__heading"><span className="ds-journey__count">Step {at + 1} of {steps.length}</span><span aria-hidden="true"> · </span><strong>{current.title}</strong></p>
          {subSteps.length > 0 && (
            <ul className="ds-journey__subs" role="list" aria-label={`${current.title}, its parts`}>
              {subSteps.map(sub => {
                const body = <>
                  <SubMarker state={sub.state} />
                  <span className="ds-journey__sub-text">
                    <span className="ds-journey__sub-title">{sub.title}</span>
                    {sub.detail && <span className="ds-journey__sub-detail">{sub.detail}</span>}
                    <span className="sr-only">, {SUB_TEXT[sub.state]}</span>
                  </span>
                  {sub.onSelect && <Icon name="right" size={16} className="ds-journey__sub-go" />}
                </>;
                return (
                  <li key={sub.key} className="ds-journey__sub" data-state={sub.state}>
                    {sub.onSelect ? <button type="button" className="ds-journey__sub-row" onClick={sub.onSelect}>{body}</button> : <span className="ds-journey__sub-row">{body}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </nav>
  );
}
