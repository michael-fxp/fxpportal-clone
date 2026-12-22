import type { ReactNode } from "react";
import { cx } from "./utils";

/** One program of a `PriceStrip`: its name, its price, a note after the price ("€1,250/window") and whether it is the one chosen (shown in gold). */
export type PriceStripItem = { key: string; label: string; price: string; note?: string; chosen?: boolean };

/**
 * Issue #705: a read-only strip of the prices a list gives, under the window staircase: "One Window €1,600 · Two Window €2,500 (€1,250/window) · Only €900 more", and a line
 * under it that says why they cannot be edited. The chosen program's price is gold (also marked for assistive technology). `extra` is the last part, set apart in gold
 * ("Only €900 more"). It is not a form control and holds no state.
 */
export function PriceStrip({ items, extra, note, className, "aria-label": label = "Prices" }: { items: readonly PriceStripItem[]; extra?: ReactNode; note?: ReactNode; className?: string; "aria-label"?: string }) {
  return (
    <div className={cx("ds-price-strip", className)} role="group" aria-label={label}>
      <p className="ds-price-strip__line">
        {items.map((item, index) => (
          <span key={item.key} className="ds-price-strip__part">
            {index > 0 && <span className="ds-price-strip__dot" aria-hidden="true"> · </span>}
            <span className="ds-price-strip__label">{item.label}</span>{" "}
            <span className={cx("ds-price-strip__price", item.chosen && "is-chosen")} data-chosen={item.chosen ? "true" : undefined}>{item.price}{item.chosen && <span className="sr-only"> (chosen)</span>}</span>
            {item.note && <span className="ds-price-strip__note-inline"> ({item.note})</span>}
          </span>
        ))}
        {extra && <span className="ds-price-strip__part"><span className="ds-price-strip__dot" aria-hidden="true"> · </span><span className="ds-price-strip__extra">{extra}</span></span>}
      </p>
      {note && <p className="ds-price-strip__note">{note}</p>}
    </div>
  );
}
