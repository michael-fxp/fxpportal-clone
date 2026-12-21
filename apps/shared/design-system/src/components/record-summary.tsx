import { useId } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Avatar } from "./avatar";
import { cx } from "./utils";

/**
 * One label and value in a `RecordSummary` details row or a `FactGrid`. `icon` sits before the value; `figure` sets the value in the monospace figure style.
 * `hint` (issue #690) is one muted line under the value, in the normal type, such as the time zone under an offer expiry.
 */
export type RecordField = { label: string; value: ReactNode; icon?: IconName; figure?: boolean; hint?: ReactNode };

/**
 * Issue #543: a record's summary card at the top of a single-column detail page (Approval Details). The first row holds the initials avatar, the title (the page's h1 by default),
 * the status badge, an `aside` such as the pathway chip (`ProgressStepsPopover`), and the `actions` at its right edge. `actionsNotice` shows right under that row, so a
 * result stays under the buttons that caused it. Then a muted one-line `note` ("Read only"), the `details` row and the `children` (compact notices, such as `Alert`s).
 * Under 640px the name, badge and chip stack, and the actions move to a bar fixed to the bottom of the screen (`stickyActions`, on by default); the bar exists only when
 * there are actions. The details row is 1 column on phones, 2 from 640px and up to 5 from 1024px. No state, so it also works in server components.
 */
export function RecordSummary({ title, titleAs: Title = "h1", avatarName, badge, aside, actions, actionsLabel = "Actions", actionsNotice, note, lead, details = [], detailsLabel = "Details", stickyActions = true, children, className }: {
  title: string;
  titleAs?: "h1" | "h2";
  /** The name the initials come from (the title by default). */
  avatarName?: string;
  badge?: ReactNode;
  /** After the badge in the title row: the progress chip. */
  aside?: ReactNode;
  actions?: ReactNode;
  actionsLabel?: string;
  /** The result of an action (an `Alert`), shown right under the title row. */
  actionsNotice?: ReactNode;
  /** One muted line under the title row, such as "Read only" or "Decided on 12 Dec 2026". */
  note?: ReactNode;
  /** Issue #656: the facts that matter now and the one next action (a `FactGrid variant="stats"` with its `action`), between the note and the details row. */
  lead?: ReactNode;
  details?: readonly RecordField[];
  detailsLabel?: string;
  /** Under 640px the actions sit in a bar fixed to the bottom of the screen. */
  stickyActions?: boolean;
  /** Compact notices at the foot of the card. */
  children?: ReactNode;
  className?: string;
}) {
  const titleId = useId();
  return (
    <section className={cx("form-card ds-record-summary", className)} aria-labelledby={titleId}>
      <div className="ds-record-summary__head">
        <Avatar name={avatarName || title} size="lg" className="ds-record-summary__avatar" decorative />
        <div className="ds-record-summary__identity">
          <Title id={titleId} className="ds-record-summary__title">{title}</Title>
          {(badge || aside) && <div className="ds-record-summary__chips">{badge}{aside}</div>}
        </div>
        {actions && <div role="group" aria-label={actionsLabel} className={cx("ds-record-summary__actions", stickyActions && "ds-record-summary__actions--sticky")}>{actions}</div>}
      </div>
      {actionsNotice && <div className="ds-record-summary__notice">{actionsNotice}</div>}
      {note && <p className="ds-record-summary__note">{note}</p>}
      {lead && <div className="ds-record-summary__lead">{lead}</div>}
      {details.length > 0 && <FactGrid fields={details} columns={5} aria-label={detailsLabel} className="ds-record-summary__details" />}
      {children && <div className="ds-record-summary__notices">{children}</div>}
    </section>
  );
}

/** What an empty value shows: a dash, as the data tables do. */
const EMPTY = "\u2014";

type FactGridBase = { fields: readonly RecordField[]; columns?: 2 | 3 | 5; className?: string; "aria-label"?: string };
/**
 * `tone` of the next-action tile (issue #690): `act` and `wait` keep the gold tile; `done` is the neutral tile with its text in the success green, for a record with nothing left to do.
 * The words say it too, so the tone is never the only signal.
 */
export type NextActionTone = "act" | "wait" | "done";
/** The next-action tile exists only with `stats`: the type says so, so a caller cannot pass an `action` that the grid would drop. */
export type FactGridProps = FactGridBase & ({ variant?: "plain"; action?: never } | { variant: "stats"; action?: { label: string; content: ReactNode; tone?: NextActionTone } });


/**
 * Issue #543: labels over values in a grid (a `<dl>`): 1 column on phones, 2 from 640px and `columns` (3 or 5) from 1024px. `stats` sets the values large, for a few
 * money figures side by side (Total price, Verified, Remaining). An empty value shows a dash.
 * Issue #656: with `stats`, `action` is a last tile for the one next action: a label and any content (text and a button), set in the normal type, not the figure type.
 * Issue #690: the action's text and button sit side by side when there is room; with `tone: "done"` the tile is neutral and the text green, and there is no button.
 */
export function FactGrid({ fields, columns = 3, variant = "plain", action, className, "aria-label": label }: FactGridProps) {
  return (
    <dl className={cx("ds-fact-grid", `ds-fact-grid--${columns}`, variant === "stats" && "ds-fact-grid--stats", className)} aria-label={label}>
      {fields.map((field, index) => (
        <div className="ds-fact-grid__item" key={`${field.label}:${index}`}>
          <dt>{field.label}</dt>
          <dd className={field.figure ? "fxp-figure" : undefined}>
            {field.icon && <Icon name={field.icon} size={16} className="ds-fact-grid__icon" />}
            {field.value === "" || field.value === null || field.value === undefined ? <span className="ds-fact-grid__empty">{EMPTY}</span> : field.value}
            {field.hint && <span className="ds-fact-grid__hint">{field.hint}</span>}
          </dd>
        </div>
      ))}
      {action && (
        <div className={cx("ds-fact-grid__item ds-fact-grid__item--action", action.tone === "done" && "ds-fact-grid__item--done")}>
          <dt>{action.label}</dt>
          <dd>{action.content}</dd>
        </div>
      )}
    </dl>
  );
}
