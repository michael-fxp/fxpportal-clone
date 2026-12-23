import type { CSSProperties, ReactNode } from "react";
import { cx } from "./utils";

/** One label and value of a `SummaryGrid`. `error` turns the value red and shows the message under it (issue #705: a field that sits in an Edit modal and failed the save checks). */
export type SummaryItem = { key: string; /** Text, or text with a tag after it (`SourceTag`). */ label: ReactNode; value?: ReactNode; error?: string; /** Set the value in the monospace face with tabular figures (a date, a phone number). */ figure?: boolean; /** The item takes the whole row (a long value such as an email address). */ wide?: boolean };

/** What an empty value shows: a dash, as `FactGrid` and the data tables do. */
const EMPTY = "\u2014";

/**
 * Issue #705: the values of a record in a bordered panel, as labels over values in 2 to 4 columns (1 on a phone, 2 on a tablet). It stands for the fields of an Edit modal: the
 * page shows what is saved, the modal changes it. A value that is empty shows a dash. An item with an `error` shows its value in the error colour and the message under it
 * (`role="alert"`), so a problem in a field that is not on the page is still seen. `footer` is a row at the bottom of the same panel (a button such as "Add player details",
 * or a tick and a chip). A `<dl>`, so server components can render it too (no state).
 * `variant` drops the panel for a grid that already sits in a card, always in 2 columns: `flat` for small profile facts, `facts` for the card's main facts (larger values, a rule
 * between the rows).
 */
export function SummaryGrid({ items, columns = 3, variant = "panel", footer, className, "aria-label": label }: {
  items: readonly SummaryItem[]; /** The most columns of the panel; `flat` and `facts` keep 2. */ columns?: 2 | 3 | 4; variant?: "panel" | "flat" | "facts"; footer?: ReactNode; className?: string; "aria-label"?: string;
}) {
  return (
    <div className={cx("ds-summary-grid", variant !== "panel" && `ds-summary-grid--${variant}`, className)}>
      <dl className={cx("ds-summary-grid__list", `ds-summary-grid__list--${columns}`)} aria-label={label}>
        {items.map(item => {
          const empty = item.value === undefined || item.value === null || item.value === "" || item.value === false;
          return (
            <div className={cx("ds-summary-grid__item", item.wide && "ds-summary-grid__item--wide", item.error && "is-error")} key={item.key}>
              <dt>{item.label}</dt>
              <dd className={cx(item.figure && "fxp-figure", item.error && "ds-summary-grid__value--error")}>{empty ? <span className="ds-summary-grid__empty">{EMPTY}</span> : item.value}</dd>
              {item.error && <p className="ds-summary-grid__error" role="alert">{item.error}</p>}
            </div>
          );
        })}
      </dl>
      {footer && <div className="ds-summary-grid__footer">{footer}</div>}
    </div>
  );
}

/**
 * Issue #705: a long text shown read only, cut to `lines` lines (2 by default) with an ellipsis, under a small label, for example the letter opening before it prints. The whole
 * text stays in the page (and in the `title`) for screen readers and a hover. No text shows `placeholder`. An `error` turns the border red and shows the message under it.
 */
export function TextPreview({ label, text, lines = 2, placeholder = EMPTY, error, className }: { label: string; text: string; lines?: number; placeholder?: string; error?: string; className?: string }) {
  return (
    <div className={cx("ds-text-preview", error && "is-error", className)}>
      <span className="ds-text-preview__label">{label}</span>
      <p className="ds-text-preview__text" style={{ "--preview-lines": lines } as CSSProperties} title={text || undefined}>{text || placeholder}</p>
      {error && <p className="ds-summary-grid__error" role="alert">{error}</p>}
    </div>
  );
}

/**
 * Issue #705: one control with a button at its end on a quiet bordered row: a tick and "Edit payer", for a choice whose details open in a modal. The row wraps on a phone, the
 * button under the text. `children` is the control (a `Checkbox`), `action` the button.
 */
export function ActionRow({ children, action, className }: { children: ReactNode; action: ReactNode; className?: string }) {
  return (
    <div className={cx("ds-action-row", className)}>
      <div className="ds-action-row__main">{children}</div>
      <div className="ds-action-row__action">{action}</div>
    </div>
  );
}

/**
 * Issue #705: a labelled line of read-only text at the foot of a card, set apart by a dashed rule ("Why window 1: Regular game time is the fastest way to raise your level."). An
 * `error` shows under it in red. It is not a field: the text is changed elsewhere (a modal).
 */
export function CardNote({ label, children, error, className }: { label: string; children: ReactNode; error?: string; className?: string }) {
  return (
    <div className={cx("ds-card-note", error && "is-error", className)}>
      <p className="ds-card-note__text"><strong>{label}:</strong> {children}</p>
      {error && <p className="ds-summary-grid__error" role="alert">{error}</p>}
    </div>
  );
}
