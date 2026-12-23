import { createElement, useId } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { StatusBadge } from "./status-badge";
import type { StatusTone } from "./status-badge";
import { cx } from "./utils";

/**
 * Review cards (issue #690): the pieces of a record's review page (Approvals, Player Review) after the Stitch mockup. Every block of the page is one `ReviewBlock`: a title, a status pill
 * at the top right, the body (label-over-value grids from `FactGrid`, `PaymentRow`s, `LockedRates`) and the actions at the bottom right with their notice under them. No state, so they also work in server components.
 */

/** The pill at the top right of a `ReviewBlock`: short words ("Needs action", "Terms accepted Dec 21"); the tone is never the only signal. */
export type ReviewStatus = { label: ReactNode; tone?: StatusTone };

/**
 * One block of a review page: the title and the status pill on one row over a hairline, the `children`, then the `actions` (buttons) bottom right with the `notice` (an `Alert`) under them,
 * never beside them. `id` is the anchor a "go to" button scrolls to. The title is an h2 by default (`headingLevel`).
 */
export function ReviewBlock({ id, title, headingLevel = 2, status, actions, notice, className, children }: {
  id?: string; title: ReactNode; headingLevel?: 2 | 3; status?: ReviewStatus;
  /** Buttons, aligned to the right below the body. */
  actions?: ReactNode;
  /** The result of an action, under the buttons. */
  notice?: ReactNode;
  className?: string; children?: ReactNode;
}) {
  const titleId = useId();
  const hasFoot = !!actions || !!notice;
  return (
    <section id={id} className={cx("form-card ds-review-block", className)} aria-labelledby={titleId}>
      <header className="ds-review-block__head">
        {createElement(`h${headingLevel}`, { id: titleId, className: "ds-review-block__title" }, title)}
        {status && <StatusBadge tone={status.tone}>{status.label}</StatusBadge>}
      </header>
      {children != null && children !== false && <div className="ds-review-block__body">{children}</div>}
      {hasFoot && (
        <div className="ds-review-block__foot">
          {actions && <div className="ds-review-block__actions">{actions}</div>}
          {notice}
        </div>
      )}
    </section>
  );
}

/** Two panes side by side from 900px (the first narrower, 5 to 7), stacked on a phone. For a card that shows something on the left and the form that acts on it on the right. */
export function ReviewColumns({ start, end, className }: { start: ReactNode; end: ReactNode; className?: string }) {
  return <div className={cx("ds-review-columns", className)}><div className="ds-review-columns__start">{start}</div><div className="ds-review-columns__end">{end}</div></div>;
}

/**
 * The foot of a form inside a card: a muted `note` at the left (the locked quote the amount is checked against) and the buttons (`children`) at the right, wrapping on a phone;
 * the `notice` (the result, an `Alert`) sits under both, never beside the button.
 */
export function ReviewFormFoot({ note, notice, children }: { note?: ReactNode; notice?: ReactNode; children: ReactNode }) {
  return (
    <div className="ds-review-form-foot">
      <div className="ds-review-form-foot__row">
        {note && <p className="ds-review-form-foot__note">{note}</p>}
        <div className="ds-review-form-foot__actions">{children}</div>
      </div>
      {notice}
    </div>
  );
}

/** One label and value of a `PaymentRow` (Declared, Received, Channel). */
export type PaymentFact = { label: string; value: ReactNode; figure?: boolean };

/**
 * One payment or proof as a row: the title with a muted line under it (when the proof came in, when it was checked), the method as a pill at the right, the facts as label-over-value
 * (a `<dl>`), then `children` (notes) and the `actions` (Open proof, Reject / void). `tone="muted"` greys a row that no longer counts (a rejected proof, a voided part).
 */
export function PaymentRow({ title, meta, method, facts = [], actions, tone = "default", children }: {
  title: ReactNode; meta?: ReactNode; method?: string; facts?: readonly PaymentFact[]; actions?: ReactNode; tone?: "default" | "muted"; children?: ReactNode;
}) {
  return (
    <article className={cx("ds-payment-row", tone === "muted" && "ds-payment-row--muted")}>
      <div className="ds-payment-row__head">
        <div className="ds-payment-row__heading">
          <p className="ds-payment-row__title">{title}</p>
          {meta && <p className="ds-payment-row__meta">{meta}</p>}
        </div>
        {method && <StatusBadge tone="info">{method}</StatusBadge>}
      </div>
      {facts.length > 0 && (
        <dl className="ds-payment-row__facts">
          {facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd className={fact.figure ? "fxp-figure" : undefined}>{fact.value}</dd></div>)}
        </dl>
      )}
      {children}
      {actions && <div className="ds-payment-row__actions">{actions}</div>}
    </article>
  );
}

/** One currency of `LockedRates`: its code and the units per 1 EUR, as the page shows them (already rounded). */
export type LockedRate = { currency: string; value: string; /** A currency locked at a fixed price. */ fixed?: boolean };

/**
 * The strip of rates locked on an offer: "Locked rates (per 1 EUR)" with when and where they came from (`meta`) at the right, then one cell per currency. Without rates it says
 * `emptyText` ("EUR only"). Plain markup.
 */
export function LockedRates({ rates, unit = "per 1 EUR", meta, emptyText = "EUR only", icon = "lock-simple", className }: {
  rates: readonly LockedRate[]; unit?: string; meta?: ReactNode; emptyText?: string; icon?: IconName; className?: string;
}) {
  const titleId = useId();
  return (
    <div className={cx("ds-locked-rates", className)}>
      <div className="ds-locked-rates__head">
        <p id={titleId} className="ds-locked-rates__title"><Icon name={icon} size={14} /> <span>Locked rates</span> <span className="ds-locked-rates__unit">({unit})</span></p>
        {meta && <p className="ds-locked-rates__meta">{meta}</p>}
      </div>
      {rates.length > 0
        ? <ul className="ds-locked-rates__list" aria-labelledby={titleId}>{rates.map(rate => <li key={rate.currency}><span className="ds-locked-rates__code">{rate.currency}</span><strong className="fxp-figure">{rate.value}</strong>{rate.fixed && <span className="ds-locked-rates__fixed">fixed</span>}</li>)}</ul>
        : <p className="ds-locked-rates__empty">{emptyText}</p>}
    </div>
  );
}

/** A one-line result with a tone icon, after a card's content ("Saved · Funds received. The player is in."). A status message for screen readers; the words carry the tone. */
export function StatusLine({ tone = "success", icon = "check-circle", children }: { tone?: "success" | "neutral"; icon?: IconName; children: ReactNode }) {
  return <p className={cx("ds-status-line", `ds-status-line--${tone}`)} role="status"><Icon name={icon} size={16} /><span>{children}</span></p>;
}
