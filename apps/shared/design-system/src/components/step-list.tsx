"use client";
import { useState } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";

export type StepListState = "current" | "pending" | "done" | "locked";
export type StepListItem = { id: string; title: string; state: StepListState };

const STATE_TEXT: Record<StepListState, string> = { current: "Current step", pending: "Open", done: "Done", locked: "Locked" };

function Marker({ state, number }: { state: StepListState; number: number }) {
  return (
    <span className={cx("ds-step-list__marker", `ds-step-list__marker--${state}`)} aria-hidden="true">
      {state === "current" ? number : state === "done" ? <Icon name="check-circle" size={18} weight="fill" /> : state === "locked" ? <Icon name="lock" size={16} /> : <Icon name="circle-dashed" size={18} />}
    </span>
  );
}

/**
 * A vertical step list for a wizard (issue #143): one button per step, with a marker for its state. `current` shows a coloured dot with the step
 * number, `pending` a dotted circle, `done` a check and `locked` a lock. `selected` is the step on screen (`aria-current="step"`); every step can be
 * pressed, so the app decides what a locked step shows. Each step states its state in text for assistive technology.
 * Below 760px the list collapses to a "Step N of M" bar that opens the same list as a dropdown.
 */
export function StepList({ steps, selected, onSelect, label = "Steps", className }: {
  steps: readonly StepListItem[];
  /** The id of the step on screen. */
  selected: string;
  onSelect: (id: string) => void;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const index = Math.max(0, steps.findIndex(step => step.id === selected)), shown = steps[index];
  return (
    <nav className={cx("ds-step-list", open && "is-open", className)} aria-label={label}>
      <button type="button" className="ds-step-list__toggle" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <span className="ds-step-list__count">Step {index + 1} of {steps.length}</span>
        {shown && <span className="ds-step-list__toggle-title">{shown.title}</span>}
        <Icon name="chevron" size={16} />
      </button>
      <ol className="ds-step-list__items" role="list">
        {steps.map((step, position) => (
          <li key={step.id}>
            <button type="button" className={cx("ds-step-list__step", `ds-step-list__step--${step.state}`, step.id === selected && "is-selected")} aria-current={step.id === selected ? "step" : undefined}
              onClick={() => { setOpen(false); onSelect(step.id); }}>
              <Marker state={step.state} number={position + 1} />
              <span className="ds-step-list__title">{step.title}<span className="sr-only">, {STATE_TEXT[step.state]}</span></span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
