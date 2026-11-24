"use client";
import { useId, useState } from "react";
import { DayPicker } from "react-day-picker";
import { Icon } from "./icons";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { cx } from "./utils";

const pad = (part: number) => String(part).padStart(2, "0");
/** A local calendar date as YYYY-MM-DD. */
export const localIsoDate = (date: Date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** YYYY-MM-DD as a local Date at midnight, or undefined when it is not a real date. */
export function parseIsoDate(value: string | undefined): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!match) return undefined;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return localIsoDate(date) === value ? date : undefined;
}
/** "November 18, 2026" (owner, 19 Nov 2026: one date format across onboarding). */
export const formatIsoDate = (value: string) => {
  const date = parseIsoDate(value);
  return date ? date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
};

export type DatePickerProps = {
  id?: string; name?: string;
  /** YYYY-MM-DD, or "" for no date. */
  value: string;
  onChange: (value: string) => void;
  /** Earliest and latest dates that can be picked, YYYY-MM-DD. */
  min?: string; max?: string;
  /**
   * One suggested day, YYYY-MM-DD, marked on the calendar (a ring) and opened first when no date is picked. `highlightLabel` names it in a legend under the calendar and in the
   * day's accessible name, for example "4 weeks".
   */
  highlight?: string; highlightLabel?: string;
  placeholder?: string;
  required?: boolean; disabled?: boolean;
  "aria-describedby"?: string; "aria-invalid"?: boolean; "aria-label"?: string;
  className?: string;
};

/** The shadcn date picker: a field-styled button that opens a react-day-picker calendar in a Radix Popover. The value is a YYYY-MM-DD string, posted under `name`. */
export function DatePicker({ id: idProp, name, value, onChange, min, max, highlight, highlightLabel, placeholder = "Pick a date", required, disabled, className, ...aria }: DatePickerProps) {
  const id = idProp || "date-" + useId().replaceAll(":", "");
  const [open, setOpen] = useState(false);
  const selected = parseIsoDate(value), from = parseIsoDate(min), to = parseIsoDate(max), marked = parseIsoDate(highlight);
  const label = formatIsoDate(value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button id={id} type="button" disabled={disabled} className={cx("field ds-date-picker", aria["aria-invalid"] && "is-error", className)}
          aria-haspopup="dialog" aria-expanded={open} aria-required={required || undefined}
          aria-label={aria["aria-label"]} aria-invalid={aria["aria-invalid"]} aria-describedby={aria["aria-describedby"]}>
          <Icon name="calendar" size={18} className="ds-date-picker__icon" />
          <span className={cx("ds-date-picker__value", !label && "is-placeholder")}>{label || placeholder}</span>
        </button>
      </PopoverTrigger>
      {name && <input type="hidden" name={name} value={value} />}
      <PopoverContent className="ds-date-picker__popover" align="start" sideOffset={6} collisionPadding={12}>
        <DayPicker mode="single" weekStartsOn={1} showOutsideDays selected={selected} defaultMonth={selected ?? marked ?? to}
          modifiers={marked ? { highlight: marked } : undefined} modifiersClassNames={{ highlight: "ds-calendar__highlight" }}
          labels={marked && highlightLabel ? { labelDayButton: (date, modifiers) => `${date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}${modifiers.highlight ? `, ${highlightLabel}` : ""}${modifiers.selected ? ", selected" : ""}` } : undefined}
          footer={marked && highlightLabel ? <p className="ds-calendar__legend"><span className="ds-calendar__legend-mark" aria-hidden="true" />{highlightLabel}: {formatIsoDate(highlight!)}</p> : undefined}
          startMonth={from} endMonth={to} disabled={[...(from ? [{ before: from }] : []), ...(to ? [{ after: to }] : [])]}
          onSelect={date => { if (date) { onChange(localIsoDate(date)); setOpen(false); } }}
          className="ds-calendar"
          components={{ Chevron: ({ orientation }) => <Icon name={orientation === "left" ? "left" : orientation === "right" ? "right" : orientation === "up" ? "chevron-up" : "chevron"} size={16} /> }} />
      </PopoverContent>
    </Popover>
  );
}
