import type { ReactNode } from "react";
import { cx } from "./utils";

/** One step of `ActionSteps`: a title, an optional line under it, and the controls to do it (buttons, an upload box). */
export type ActionStepItem = { id: string; title: string; description?: ReactNode; children?: ReactNode };

/**
 * Things to do in order (portal 0.197.0, issue #653): an ordered list where each step has its number, a title, an optional line and the controls for that step, so a page can say
 * "1. Open CV Generator, 2. Upload the generated PDF" and keep each button under the step it belongs to. Server-safe (no state), semantic tokens only.
 */
export function ActionSteps({ steps, label, className }: { steps: readonly ActionStepItem[]; label: string; className?: string }) {
  return (
    <ol className={cx("ds-action-steps", className)} aria-label={label}>
      {steps.map((step, index) => (
        <li key={step.id} className="ds-action-steps__step">
          <span className="ds-action-steps__marker" aria-hidden="true">{index + 1}</span>
          <div className="ds-action-steps__body">
            <h3 className="ds-action-steps__title">{step.title}</h3>
            {step.description ? <p className="ds-action-steps__description">{step.description}</p> : null}
            {step.children}
          </div>
        </li>
      ))}
    </ol>
  );
}
