"use client";
import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { ProgressSteps, PROGRESS_STATE_TEXT, progressStepStates } from "./progress-steps";
import { StepBar } from "./progress-bar";
import type { ProgressStep, ProgressStepState } from "./progress-steps";
import { cx } from "./utils";

/** The stop a collapsed progress row previews: the current one, or the last one once every stop is complete. */
export function activeProgressStep(count: number, current: number) {
  return Math.max(0, Math.min(current, count - 1));
}

/** The width at or under which the disclosure starts closed (a phone). */
export const PROGRESS_COLLAPSE_QUERY = "(max-width: 640px)";
const COLLAPSE_QUERY = PROGRESS_COLLAPSE_QUERY;

/**
 * Progress steps that fold into one row (issue #171): a card whose header is a button previewing the active stop ("Team check · 2 of 3") and a caret;
 * no marker or number prefix, the title is tinted by state (gold current, success complete, error) and the state is also said in screen-reader text. Open, the row shows only the `label`, since the list below shows the active stop; the button opens and closes the full `ProgressSteps` under it. Closed by default on a phone (640px or less), open on
 * wider screens; `defaultOpen` fixes the first state. The button carries `aria-expanded` and `aria-controls`, and a polite status says when the
 * steps are shown or hidden. The caret turns only when motion is allowed.
 * Interactive mode: `children` (a node, or a render prop given `close`) replaces the read-only `ProgressSteps` in the panel, e.g. a list of step buttons.
 * `flush` drops the card edge and padding so the row sits in a parent card, its panel split off by the card's inner divider (`--card-pad`/`--card-gap`).
 * `flush="head"` is the same row as the first thing in a card (the CV and video step cards): a full-width inner divider also splits it from the card's content.
 * Issue #300: `bar` adds a 2px step bar under the row (done steps gold, the current one half filled), drawn inside the player frame only (the CV and Highlights steps).
 */
export function ProgressStepsDisclosure({ steps, current, error = false, label = "Progress", className, states: given, defaultOpen, flush, orientation, bar = false, children }: {
  steps: readonly ProgressStep[];
  current: number;
  error?: boolean;
  label?: string;
  className?: string;
  states?: readonly ProgressStepState[];
  /** The first state. Left out, it follows the screen width: closed on a phone, open wider. */
  defaultOpen?: boolean;
  /** Sits inside a parent card: no edge or padding of its own. `"head"`: at the top of the card, with the inner divider under it. */
  flush?: boolean | "head";
  /** The open list's layout (see `ProgressSteps`); `"vertical"` keeps it a vertical list at every width. */
  orientation?: "auto" | "vertical";
  /** Issue #300: a 2px step bar under the row (player frame only). Decorative: the row already says "2 of 4". */
  bar?: boolean;
  /** The panel's content in place of the read-only steps; a function gets `close` to fold the row (e.g. after a step is picked on a phone). */
  children?: ReactNode | ((api: { close: () => void }) => ReactNode);
}) {
  const states = given ?? progressStepStates(steps.length, current, error);
  const at = activeProgressStep(steps.length, current), state = states[at] ?? "upcoming", step = steps[at];
  if (!step) return null;
  const summary = (
    <>
      <span className="ds-progress-disclosure__title" data-state={state}>{step.title}</span>
      <span className="ds-progress-disclosure__count"><span aria-hidden="true"> · </span>{at + 1} of {steps.length}<span className="sr-only">, {PROGRESS_STATE_TEXT[state]}</span></span>
    </>
  );
  return (
    <DisclosureCard label={label} summary={summary} className={className} defaultOpen={defaultOpen} flush={flush}
      bar={bar ? <span className="ds-progress-disclosure__bar" aria-hidden="true"><StepBar total={steps.length} current={at} states={states.map(one => (one === "complete" ? "done" : one === "upcoming" ? "todo" : "current"))} /></span> : undefined}>
      {children === undefined ? <ProgressSteps steps={steps} current={current} error={error} label={label} states={states} orientation={orientation} /> : children}
    </DisclosureCard>
  );
}

/**
 * The card that folds into one row, shared by `ProgressStepsDisclosure` and the player contacts card (issue #220): a header button with the `label`
 * (shown open) or the `summary` (shown closed) and a caret, and a panel under it. Same markup and styles (`ds-progress-disclosure`) wherever it is used.
 * `defaultOpen` left out follows the screen width (closed on a phone, open wider). The button carries `aria-expanded` and `aria-controls`, and a polite
 * status says when the panel is shown or hidden. `children` may be a render prop given `close`.
 */
export function DisclosureCard({ label, summary, className, defaultOpen, flush, bar, children }: {
  label: string;
  /** The closed row's text, such as the active step and its count. */
  summary: ReactNode;
  className?: string;
  defaultOpen?: boolean;
  flush?: boolean | "head";
  /** Issue #300: a decorative line under the header row (the step bar). */
  bar?: ReactNode;
  children: ReactNode | ((api: { close: () => void }) => ReactNode);
}) {
  const [open, setOpen] = useState<boolean | null>(defaultOpen ?? null);
  const [said, setSaid] = useState("");
  const id = useId();
  useEffect(() => {
    if (open === null) setOpen(!window.matchMedia(COLLAPSE_QUERY).matches);
  }, [open]);
  const expanded = open ?? true;
  function toggle() {
    const next = !expanded;
    setOpen(next);
    setSaid(next ? `${label} shown` : `${label} hidden`);
  }
  function close() {
    if (open === false) return;
    setOpen(false);
    setSaid(`${label} hidden`);
  }
  return (
    <section className={cx("ds-progress-disclosure", flush ? "ds-progress-disclosure--flush" : undefined, flush === "head" ? "ds-progress-disclosure--head" : undefined, className)} data-state={open === null ? "auto" : open ? "open" : "closed"} aria-label={label}>
      <button type="button" className="ds-progress-disclosure__toggle" aria-expanded={expanded} aria-controls={id} onClick={toggle}>
        <span className="ds-progress-disclosure__label">{label}</span>
        <span className="ds-progress-disclosure__summary">{summary}</span>
        <Icon name="chevron" size={18} className="ds-progress-disclosure__caret" />
      </button>
      {bar}
      <div id={id} className="ds-progress-disclosure__panel" hidden={open === false}>
        {typeof children === "function" ? children({ close }) : children}
      </div>
      <span className="sr-only" role="status">{said}</span>
    </section>
  );
}
