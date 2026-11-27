"use client";
import { cx } from "./utils";

export type ChipToggleOption<T extends string> = { value: T; label: string; /** Accessible name when the chip text is a short code, for example "Goalkeeper" for GK. */ title?: string };

/**
 * A row of pill buttons that each switch on and off (issue #153), for example position filters. Any number can be on.
 * Each chip is a button with `aria-pressed`, so screen readers say "pressed" or "not pressed"; the chosen ones are filled, never only by colour (a check icon is not needed: the fill and the pressed state carry it).
 * `value` keeps the order of `options`, whatever order the chips were pressed in.
 */
export function ChipToggleGroup<T extends string>({ label, options, value, onChange, disabled = false, className }: {
  label: string; options: readonly ChipToggleOption<T>[]; value: readonly T[]; onChange: (value: T[]) => void; disabled?: boolean; className?: string;
}) {
  const on = new Set(value);
  const toggle = (item: T) => {
    const next = new Set(on);
    if (next.has(item)) next.delete(item); else next.add(item);
    onChange(options.map(option => option.value).filter(option => next.has(option)));
  };
  return (
    <div className={cx("ds-chip-toggles", className)} role="group" aria-label={label}>
      {options.map(option => (
        <button type="button" key={option.value} className="ds-chip-toggle" aria-pressed={on.has(option.value)} title={option.title} aria-label={option.title ? `${option.label} (${option.title})` : undefined} disabled={disabled} onClick={() => toggle(option.value)}>{option.label}</button>
      ))}
    </div>
  );
}
