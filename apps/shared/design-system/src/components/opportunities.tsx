import type { ReactNode } from "react";
import { Icon } from "./icons";
import { StatusDot } from "./status-badge";
import { cx } from "./utils";

/**
 * The live player's Opportunities tab (issue #231, Premium Directions screen 10), mobile first in the player shell. Flat solid surfaces, FXP gold on dark. Markup only:
 * the page keeps the state and passes the handlers.
 * - `PillTabs`: boxed tabs, the selected one gold ("Fits me", "All", "Requested"). A real tablist: `aria-selected`, and each tab controls `${idPrefix}-panel`.
 * - `OpportunityCard`: "COUNTRY · DIVISION" over "Position · Kind · Timing", a badge on the right (STRONG FIT, or a request status), requirement chips and the action
 *   when open; closed, it shows the lines, the badge and a "View" button that opens it. Issue #489: an optional `note` line under the detail (the live card's "Salary: …").
 *   Issue #482: optional labelled `facts` under the chips when open (the live card's "Perks" and "Requirements").
 * - `RequirementChips`: the outlined chips ("Age 19 to 24", "Non EU ok", "Semi pro").
 * - `OpportunityBadge`: gold (Strong fit) or muted (a status). Issue #300: `positive` is an outlined green badge with a dot (Strong fit in the player frame); there the gold
 *   badge is outlined, never solid.
 * - `opportunityActionClass`: the full-width gold button ("Request this opportunity").
 */
export type PillTab<T extends string> = { value: T; label: string };
export function PillTabs<T extends string>({ tabs, value, onChange, label, idPrefix, className }: {
  tabs: readonly PillTab<T>[]; value: T; onChange?: (value: T) => void; label: string; idPrefix: string; className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cx("ds-pill-tabs", className)}>
      {tabs.map(tab => (
        <button key={tab.value} type="button" role="tab" id={`${idPrefix}-tab-${tab.value}`} aria-selected={tab.value === value} aria-controls={`${idPrefix}-panel`}
          tabIndex={tab.value === value ? 0 : -1} className="ds-pill-tabs__tab" onClick={onChange ? () => onChange(tab.value) : undefined}>{tab.label}</button>
      ))}
    </div>
  );
}

export function OpportunityBadge({ children, tone = "gold", className }: { children: ReactNode; tone?: "gold" | "muted" | "positive"; className?: string }) {
  return <span className={cx("ds-opportunity-badge", className)} data-tone={tone}>{tone === "positive" && <StatusDot tone="positive" />}{children}</span>;
}

export function RequirementChips({ chips, label = "Requirements", className }: { chips: readonly string[]; label?: string; className?: string }) {
  if (!chips.length) return null;
  return <ul className={cx("ds-requirement-chips", className)} aria-label={label}>{chips.map(chip => <li key={chip} className="ds-requirement-chips__chip">{chip}</li>)}</ul>;
}

export type OpportunityFact = { label: string; text: string };
export function OpportunityCard({ title, detail, note, badge, chips = [], facts = [], open = true, onView, viewLabel = "View", highlight = false, children, className }: {
  title: string; detail?: string; /** Issue #489: one more line under the detail, in the ink colour (for example "Salary: €1,500–2,000 / month"). */ note?: string; badge?: ReactNode; chips?: readonly string[]; open?: boolean; onView?: () => void; viewLabel?: string;
  /** Issue #482: labelled lines under the chips, shown only when open (for example Perks and Requirements). */ facts?: readonly OpportunityFact[];
  /** Issue #300: a gold hairline and a soft gold light from the top (the Strong fit card), styled inside the player frame. */
  highlight?: boolean; children?: ReactNode; className?: string;
}) {
  // Screen 10: open, the title takes the whole first line and the detail shares the second with the badge; closed, one compact row (title, detail and the badge | View >). Issue #628: the badge stays on a closed card, under the detail, so "Matched for you" shows before the card is opened.
  return (
    <article className={cx("ds-opportunity-card", className)} data-open={open ? "" : undefined} data-highlight={highlight ? "" : undefined} aria-label={title}>
      {open ? (
        <header className="ds-opportunity-card__head">
          <h2 className="ds-opportunity-card__title ds-display">{title}</h2>
          {detail || badge ? <div className="ds-opportunity-card__meta">{detail ? <p className="ds-opportunity-card__detail">{detail}</p> : <span />}{badge ?? null}</div> : null}
          {note ? <p className="ds-opportunity-card__note">{note}</p> : null}
        </header>
      ) : (
        <header className="ds-opportunity-card__head ds-opportunity-card__head--row">
          <div className="ds-opportunity-card__lines">
            <h2 className="ds-opportunity-card__title ds-display">{title}</h2>
            {detail ? <p className="ds-opportunity-card__detail">{detail}</p> : null}
            {note ? <p className="ds-opportunity-card__note">{note}</p> : null}
            {badge ? <div className="ds-opportunity-card__tags">{badge}</div> : null}
          </div>
          {onView ? <button type="button" className="ds-opportunity-card__view" onClick={onView} aria-label={`${viewLabel} ${title}`}>{viewLabel}<Icon name="right" size={16} /></button> : null}
        </header>
      )}
      {open && chips.length ? <RequirementChips chips={chips} /> : null}
      {open && facts.length ? <dl className="ds-opportunity-card__facts">{facts.map(fact => <div key={fact.label} className="ds-opportunity-card__fact"><dt>{fact.label}</dt><dd>{fact.text}</dd></div>)}</dl> : null}
      {open && children ? <div className="ds-opportunity-card__action">{children}</div> : null}
    </article>
  );
}

export function OpportunityList({ label, children, empty, className }: { label: string; children?: ReactNode; empty?: string; className?: string }) {
  const has = Array.isArray(children) ? children.length > 0 : !!children;
  return has ? <div className={cx("ds-opportunity-list", className)} aria-label={label} role="group">{children}</div> : empty ? <p className="ds-opportunity-list__empty">{empty}</p> : null;
}

/** The class for a card's main action (a button): full width, gold, black text. Disabled: muted. */
export const opportunityActionClass = "ds-opportunity-action";
