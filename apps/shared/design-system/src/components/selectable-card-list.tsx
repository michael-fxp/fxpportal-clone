"use client";
import type { ReactNode } from "react";
import { Button } from "./button";
import { cx } from "./utils";

/**
 * A list of cards, each with an optional checkbox "Select <name>" (issue #153: the Players Cards view, the only view on narrow screens). The consumer renders each card's
 * body. While `loading` it shows `skeleton` placeholder cards (the "Loading…" status stays for screen readers); then the error with Try again, the empty message, or the cards.
 * Selection is controlled: `selected` holds the keys, `onToggle` flips one.
 */
export function SelectableCardList<T>({ label, items, itemKey, itemName, renderCard, selected, onToggle, loading = false, skeleton = 6, error, onRetry, emptyMessage = "No records found.", className }: {
  label: string; items: readonly T[]; itemKey: (item: T) => string; itemName: (item: T) => string; renderCard: (item: T) => ReactNode;
  /** With `onToggle`, each card has a checkbox. */
  selected?: ReadonlySet<string>; onToggle?: (key: string) => void;
  loading?: boolean; skeleton?: number; error?: string; onRetry?: () => void; emptyMessage?: ReactNode; className?: string;
}) {
  const selectable = !!onToggle;
  if (loading) return (
    <ul className={cx("ds-card-list", className)} aria-label={label} aria-busy="true">
      {Array.from({ length: Math.max(1, skeleton) }, (_, index) => (
        <li key={index} className="ds-card-list__card ds-card-list__card--skeleton" aria-hidden={index === 0 ? undefined : true}>
          {index === 0 && <span className="sr-only" role="status">Loading…</span>}
          <span className="ds-skeleton ds-skeleton--title" aria-hidden="true" /><span className="ds-skeleton" aria-hidden="true" /><span className="ds-skeleton ds-skeleton--short" aria-hidden="true" />
        </li>
      ))}
    </ul>
  );
  if (error || !items.length) return (
    <div className={cx("ds-card-list__state", className)}>
      {error ? <div role="alert">{error}{onRetry && <Button type="button" variant="clear" onClick={onRetry}>Try again</Button>}</div> : emptyMessage}
    </div>
  );
  return (
    <ul className={cx("ds-card-list", className)} aria-label={label}>
      {items.map(item => {
        const key = itemKey(item), on = !!selected?.has(key);
        return (
          <li key={key} className="ds-card-list__card" data-selected={on || undefined}>
            {selectable && <input type="checkbox" className="ds-card-list__check" aria-label={`Select ${itemName(item)}`} checked={on} onChange={() => onToggle!(key)} />}
            <div className="ds-card-list__body">{renderCard(item)}</div>
          </li>
        );
      })}
    </ul>
  );
}
