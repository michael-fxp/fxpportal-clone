import { useId } from "react";
import type { ReactNode, Ref } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { linkPreview } from "./links";
import { cx } from "./utils";

/**
 * The top of a form page with a read view and an edit view: an optional `back` control on its own row, the title over a muted `status` line, an `action` at the end of the title row,
 * and one muted line of `intro`. `titleRef` lets the page move focus to the title when it swaps the views.
 */
export function AnswerHeader({ title, status, intro, back, action, titleRef }: {
  title: string; status?: ReactNode; intro?: ReactNode; back?: ReactNode; action?: ReactNode; titleRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <header className="ds-answer-header">
      {back && <div className="ds-answer-header__back">{back}</div>}
      <div className="ds-answer-header__row">
        <div className="ds-answer-header__titles">
          <h1 ref={titleRef} className="ds-answer-header__title" tabIndex={titleRef ? -1 : undefined}>{title}</h1>
          {status && <p className="ds-answer-header__status">{status}</p>}
        </div>
        {action}
      </div>
      {intro && <p className="ds-answer-header__intro">{intro}</p>}
    </header>
  );
}

/** Saved answers on one flat card: a small uppercase heading, an optional `badge` at the end of its row, then the content. `flush` lets rows (`LinkRow`) reach the card's edges. */
export function AnswerCard({ title, badge, flush = false, className, children }: { title: string; badge?: ReactNode; flush?: boolean; className?: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <section className={cx("ds-answer-card", flush && "ds-answer-card--flush", className)} aria-labelledby={titleId}>
      <div className="ds-answer-card__head"><h2 id={titleId} className="ds-answer-card__title">{title}</h2>{badge}</div>
      {children}
    </section>
  );
}

/** One link as a full-width row: a gold icon tile, the label over a short preview of the address, and "Open" at the end. The whole row opens the link in a new tab. */
export function LinkRow({ icon, label, href }: { icon: IconName; label: string; href: string }) {
  return (
    <a className="ds-link-row" href={href} target="_blank" rel="noopener noreferrer">
      <span className="ds-link-row__icon"><Icon name={icon} size={18} /></span>
      <span className="ds-link-row__text"><span className="ds-link-row__label">{label}</span><span className="ds-link-row__preview">{linkPreview(href)}</span></span>
      <span className="ds-link-row__open">Open<Icon name="external-link" size={16} /></span>
    </a>
  );
}

/** The buttons that end a form or a read view: one button takes the full width; with two, the first (Save) fills a phone's width beside the second (Cancel). */
export function SaveRow({ children }: { children: ReactNode }) {
  return <div className="ds-save-row">{children}</div>;
}
