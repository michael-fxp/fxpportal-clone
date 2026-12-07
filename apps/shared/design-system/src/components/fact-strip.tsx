import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";

export type Fact = { label: string; value: ReactNode; /** Numbers line up (tabular figures). */ figure?: boolean };

/**
 * Issue #473: a record's few key facts side by side on one tinted card, for example a player's Position, Age, Passport and Level at the top of a modal.
 * A `<dl>`: 2 columns on phones, as many columns as facts (up to 4) from 640px. Server-safe (no state).
 */
export function FactStrip({ facts, className, "aria-label": label }: { facts: readonly Fact[]; className?: string; "aria-label"?: string }) {
  return (
    <dl className={cx("ds-fact-strip", className)} aria-label={label}>
      {facts.map(fact => (
        <div className="ds-fact-strip__item" key={fact.label}>
          <dt>{fact.label}</dt>
          <dd className={fact.figure ? "fxp-figure" : undefined}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Issue #473: the empty state of a panel that would hold a file or media (a CV that is not available, a video that is not ready): an icon, a title and one muted line,
 * centred in a dashed box at least as tall as the media it stands for, so two panels side by side keep the same height.
 */
export function EmptyPanel({ icon, title, children, className }: { icon: IconName; title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cx("ds-empty-panel", className)}>
      <Icon name={icon} size={32} className="ds-empty-panel__icon" />
      <p className="ds-empty-panel__title">{title}</p>
      {children && <p className="ds-empty-panel__text">{children}</p>}
    </div>
  );
}
