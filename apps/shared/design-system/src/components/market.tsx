import type { ReactNode } from "react";
import { cx } from "./utils";

/**
 * The live player's Market tab (issue #230, Premium Directions screen 09), mobile first in the player shell. Flat solid surfaces, FXP gold on dark.
 * - `MarketHeader`: a gold eyebrow ("YOUR MARKET") over the current stage name in capitals.
 * - `StageTimeline`: one row per stage on a rail: reached stages white with their date, the current one gold with "Now", future ones grey.
 * - `MarketCard` in `MarketCards`: a country in capitals over its level, three to a row (two on a narrow screen).
 * - `FeedbackCard`: "CLUB FEEDBACK" with the topic on the right, the curated words and one action (or a done line).
 */
export function MarketHeader({ eyebrow, title, className }: { eyebrow: string; title: string; className?: string }) {
  return (
    <header className={cx("ds-market-header", className)}>
      <p className="ds-market-header__eyebrow">{eyebrow}</p>
      <h1 className="ds-market-header__title ds-display">{title}</h1>
    </header>
  );
}

export type TimelineStage = { name: string; state: "done" | "current" | "future"; date?: string };
export function StageTimeline({ stages, label = "Status timeline", className }: { stages: readonly TimelineStage[]; label?: string; className?: string }) {
  return (
    <ol className={cx("ds-stage-timeline", className)} aria-label={label}>
      {stages.map(stage => (
        <li key={stage.name} className="ds-stage-timeline__item" data-state={stage.state} aria-current={stage.state === "current" ? "step" : undefined}>
          <span className="ds-stage-timeline__dot" aria-hidden="true" />
          <span className="ds-stage-timeline__name">{stage.name}</span>
          {stage.date ? <span className="ds-stage-timeline__date">{stage.date}</span> : null}
        </li>
      ))}
    </ol>
  );
}

export function MarketCard({ country, level, className }: { country: string; level: string; className?: string }) {
  return (
    <li className={cx("ds-market-card", className)}>
      <span className="ds-market-card__country">{country}</span>
      <span className="ds-market-card__level">{level}</span>
    </li>
  );
}
export function MarketCards({ title, children, empty, className }: { title: string; children?: ReactNode; empty?: string; className?: string }) {
  const has = Array.isArray(children) ? children.length > 0 : !!children;
  return (
    <section className={cx("ds-market-cards", className)} aria-label={title}>
      <h2 className="ds-market-cards__title">{title}</h2>
      {has ? <ul className="ds-market-cards__list">{children}</ul> : empty ? <p className="ds-market-cards__empty">{empty}</p> : null}
    </section>
  );
}

export function FeedbackCard({ eyebrow = "Club feedback", topic, children, action, done, className }: { eyebrow?: string; topic?: string; children: ReactNode; action?: ReactNode; done?: string | null; className?: string }) {
  return (
    <article className={cx("ds-feedback-card", className)} aria-label={eyebrow}>
      <header className="ds-feedback-card__head">
        <p className="ds-feedback-card__eyebrow">{eyebrow}</p>
        {topic && <p className="ds-feedback-card__topic">{topic}</p>}
      </header>
      <p className="ds-feedback-card__body">{children}</p>
      {action ? <div className="ds-feedback-card__action">{action}</div> : done ? <p className="ds-feedback-card__done">{done}</p> : null}
    </article>
  );
}
/** The class for a feedback card's action (a link or a button): gold text, no box. */
export const feedbackActionClass = "ds-feedback-card__link";
