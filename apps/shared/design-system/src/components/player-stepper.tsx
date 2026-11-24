"use client";
import { PROGRESS_COLLAPSE_QUERY, ProgressStepsDisclosure } from "./progress-disclosure";
import { ProgressSteps } from "./progress-steps";
import type { ProgressStep, ProgressStepState } from "./progress-steps";

export type PlayerStripStep = { id: string; title: string; state: "done" | "current" | "pending" | "locked" };

const PROGRESS_STATE: Record<PlayerStripStep["state"], ProgressStepState> = { done: "complete", current: "current", pending: "upcoming", locked: "upcoming" };

/**
 * The player's journey steps (issue #171) as a `ProgressStepsDisclosure` in the profile card, flush (no card edge of its own).
 * Closed (by default on a phone, and in a step screen it stays the navigation): one row with the step on screen ("CV upload · 2 of 5", tinted by state) and a caret.
 * Open (by default wider): only `title`, then the same vertical `ProgressSteps` list as the CV and video sub-steps, so both steppers share one markup and one style.
 * Here every reachable stop is a button (`onSelect` per stop) and the step on screen has `aria-current="step"`; locked stops are plain text that say "Locked".
 * The list sits in a `nav`. Picking a step on a phone folds the row again.
 */
export function PlayerStepStrip({ steps, selected, onSelect, label = "Your steps", title = "Your journey", defaultOpen }: { steps: readonly PlayerStripStep[]; selected: string; onSelect: (id: string) => void; label?: string; title?: string; defaultOpen?: boolean }) {
  const chosen = steps.findIndex(step => step.id === selected);
  const at = chosen >= 0 ? chosen : Math.max(0, steps.findIndex(step => step.state === "current"));
  const states = steps.map((step, index) => index === at && step.state !== "done" ? "current" : PROGRESS_STATE[step.state]);
  return (
    <ProgressStepsDisclosure className="ds-player-strip" flush label={title} steps={steps.map(step => ({ title: step.title }))} current={at} states={states} defaultOpen={defaultOpen}>
      {({ close }) => {
        const stops: ProgressStep[] = steps.map(step => step.state === "locked"
          ? { title: step.title, locked: true }
          : { title: step.title, onSelect: () => { if (window.matchMedia(PROGRESS_COLLAPSE_QUERY).matches) close(); onSelect(step.id); } });
        return (
          <nav className="ds-player-strip__nav" aria-label={label}>
            <ProgressSteps steps={stops} current={at} states={states} label={title} orientation="vertical" />
          </nav>
        );
      }}
    </ProgressStepsDisclosure>
  );
}
