"use client";
import { cx } from "./utils";
import { Tooltip } from "./tooltip";

export type ChipToggleOption<T extends string> = { value: T; label: string; /** Accessible name when the chip text is a short code, for example "Goalkeeper" for GK. */ title?: string };

/**
 * A row of pill buttons that each switch on and off (issue #153), for example position filters. Any number can be on, unless `max` caps it.
 * Each chip is a button with `aria-pressed`, so screen readers say "pressed" or "not pressed"; the chosen ones are filled, never only by colour (a check icon is not needed: the fill and the pressed state carry it).
 * `value` keeps the order of `options`, whatever order the chips were pressed in.
 * Issue #473: `max` disables the chips that are off once that many are on (the chosen ones stay pressable, so one can be swapped); `disabledValues` disables chosen
 * chips by value as well. `layout="grid"` sets the chips in a grid: 1 column on phones, 3 columns from 640px, each chip full width.
 * Issue #705: `ordered` keeps `value` in the order the chips were pressed and shows that order on each chosen chip as a number badge (1, 2, 3); pressing a chosen chip removes it
 * and the rest renumber. `disabledReasons` names why a chip that is off cannot be pressed now: it is disabled, a tooltip shows the reason on hover and focus of its row, and the
 * reason is in the chip's text for screen readers. The caller owns the rule (it may not be a plain count, such as two chips that share one slot), so `max` can stay unset.
 * `places` is the same rule for the number: with it, a chosen chip shows `places[value]` instead of its index in `value`, so chips that share a slot show the same number and the
 * numbers count slots, not picks. A chosen chip with no entry keeps its index.
 * `columns={4}` sets short codes in an even grid: 4 per row on a phone, 6 from 640px, so 12 positions fill every row.
 */
export function ChipToggleGroup<T extends string>({ label, options, value, onChange, disabled = false, max, disabledValues, disabledReasons, ordered = false, places, invalid = false, layout = "row", columns, className }: {
  label: string; options: readonly ChipToggleOption<T>[]; value: readonly T[]; onChange: (value: T[]) => void; disabled?: boolean;
  max?: number; disabledValues?: readonly T[]; disabledReasons?: Readonly<Partial<Record<T, string>>>; ordered?: boolean; places?: Readonly<Partial<Record<T, number>>>;
  /** The group has an error (shown by the caller): the first chip carries `aria-invalid`, so a failed save can move focus to the group. */ invalid?: boolean; layout?: "row" | "grid"; columns?: 4; className?: string;
}) {
  const on = new Set(value), off = new Set(disabledValues ?? []), full = max !== undefined && on.size >= max;
  const toggle = (item: T) => {
    if (ordered) {
      if (on.has(item)) onChange(value.filter(other => other !== item)); else if (!full) onChange([...value, item]);
      return;
    }
    const next = new Set(on);
    if (next.has(item)) next.delete(item); else if (full) return; else next.add(item);
    onChange(options.map(option => option.value).filter(option => next.has(option)));
  };
  return (
    <div className={cx("ds-chip-toggles", layout === "grid" && "ds-chip-toggles--grid", columns === 4 && "ds-chip-toggles--cols-4", ordered && "ds-chip-toggles--ordered", className)} role="group" aria-label={label}>
      {options.map(option => {
        const pressed = on.has(option.value), place = ordered && pressed ? places?.[option.value] ?? value.indexOf(option.value) + 1 : 0;
        const reason = pressed ? undefined : disabledReasons?.[option.value];
        const button = (
          <button type="button" key={option.value} className={cx("ds-chip-toggle", place > 0 && "ds-chip-toggle--ordered")} aria-pressed={pressed} aria-invalid={invalid && option === options[0] ? true : undefined} title={reason ? undefined : option.title}
            aria-label={option.title && !reason ? `${option.label} (${option.title})${place > 0 ? `, position ${place}` : ""}` : undefined}
            disabled={disabled || off.has(option.value) || (full && !pressed) || !!reason} onClick={() => toggle(option.value)}>
            {option.label}
            {place > 0 && <><span className="ds-chip-toggle__order" aria-hidden="true">{place}</span><span className="sr-only">, position {place}</span></>}
            {reason && <span className="sr-only">, not available: {reason}</span>}
          </button>
        );
        return reason ? <Tooltip key={option.value} content={reason}>{button}</Tooltip> : button;
      })}
    </div>
  );
}
