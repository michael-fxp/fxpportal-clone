import type { ReactNode } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";

/**
 * Next Action card (issue #394): the one task on a record, beside its section cards. A small "Next Action" heading, the task with a clock (or a check when nothing is pending),
 * its description, an optional action (a link or a button, passed in so the app can use its own router link) and an optional locked note under it.
 * `variant="plain"` (the Player Detail Stitch mockup) is a neutral card with a larger title and no task icon, for a card inside a section; the action keeps its own width.
 * `done` greys the card out: the title and description say there is nothing to do, so the tone is never the only signal. No state, so it also works in server components.
 */
export function NextActionCard({ title, description, action, locked, done = false, heading = "Next Action", variant = "gold", className }: {
  title: ReactNode; description?: ReactNode;
  /** A link or button that does the task. Give it `buttonClass({ className: "ds-next-action__button" })` (or the Button's className) to fill the card's width. */
  action?: ReactNode;
  /** Why the work after this task is not open yet, such as "Locked until payment & onboarding complete." */
  locked?: ReactNode;
  done?: boolean; heading?: string;
  /** `gold`: the gold card beside the sections. `plain`: neutral, inside a section. */
  variant?: "gold" | "plain"; className?: string;
}) {
  return (
    <section className={cx("ds-next-action", variant === "plain" && "ds-next-action--plain", done && "is-done", className)} aria-label={heading}>
      <h2 className="ds-next-action__heading">{heading}</h2>
      <div className="ds-next-action__task">
        {variant === "gold" && <span className="ds-next-action__icon"><Icon name={done ? "check-circle" : "clock"} size={20} /></span>}
        <div className="ds-next-action__text">
          <p className="ds-next-action__title">{title}</p>
          {description && <p className="ds-next-action__description">{description}</p>}
        </div>
      </div>
      {action && <div className="ds-next-action__action">{action}</div>}
      {locked && <p className="ds-next-action__locked"><Icon name="lock" size={16} />{locked}</p>}
    </section>
  );
}
