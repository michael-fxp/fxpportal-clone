"use client";
import { useId, useState } from "react";
import { Button } from "./button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { cx } from "./utils";

export type ColumnPickerOption<K extends string> = { key: K; label: string; /** Always shown: listed checked and disabled, so it cannot be hidden. */ fixed?: boolean };

/**
 * A "Columns" button that opens a list of checkboxes, one per table column (issue #153). `value` is the shown keys; `onChange` gets the new list in `options` order.
 * Fixed columns stay checked and cannot be unticked. "Reset" (with `onReset`) goes back to the default columns. Keyboard: the button opens the list, Tab moves through
 * the checkboxes, Escape closes it and returns focus to the button (Radix Popover).
 */
export function ColumnPicker<K extends string>({ options, value, onChange, onReset, label = "Columns", className }: {
  options: readonly ColumnPickerOption<K>[]; value: readonly K[]; onChange: (value: K[]) => void; onReset?: () => void; label?: string; className?: string;
}) {
  const [open, setOpen] = useState(false), id = useId().replaceAll(":", "");
  const shown = new Set(value);
  const toggle = (key: K) => {
    const next = new Set(shown);
    if (next.has(key)) next.delete(key); else next.add(key);
    onChange(options.filter(option => option.fixed || next.has(option.key)).map(option => option.key));
  };
  const hidden = options.filter(option => !option.fixed && !shown.has(option.key)).length;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="secondary" size="small" icon="columns" className={cx("ds-column-picker__trigger", className)} aria-controls={open ? `${id}-list` : undefined}>
          {label}{hidden > 0 && <span className="ds-column-picker__count" aria-label={`, ${hidden} hidden`}>{hidden}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="ds-column-picker" side="bottom" align="end" sideOffset={6} collisionPadding={12} avoidCollisions={false}>
        <fieldset className="ds-column-picker__list" id={`${id}-list`}>
          <legend className="ds-column-picker__title">Show columns</legend>
          {options.map(option => (
            <label key={option.key} className={cx("ds-column-picker__option", option.fixed && "is-fixed")}>
              <input type="checkbox" checked={option.fixed || shown.has(option.key)} disabled={option.fixed} onChange={() => toggle(option.key)} />
              <span>{option.label}</span>
            </label>
          ))}
        </fieldset>
        {onReset && <Button type="button" variant="clear" size="small" className="ds-column-picker__reset" onClick={onReset}>Reset to default</Button>}
      </PopoverContent>
    </Popover>
  );
}
