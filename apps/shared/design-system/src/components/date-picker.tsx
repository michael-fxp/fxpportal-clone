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
/** "November 18, 2026", for a date in running text (the payment summary). A date field shows `fieldIsoDate` instead. */
export const formatIsoDate = (value: string) => {
  const date = parseIsoDate(value);
  return date ? date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
};

/** "18/11/2026": DD/MM/YYYY, what every date field shows whatever the browser's locale (R2 §6.3, issue #365). The value stays YYYY-MM-DD. */
export const fieldIsoDate = (value: string) => {
  const date = parseIsoDate(value);
  return date ? `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}` : "";
};
/** The first year the month and year menus offer when no `min` is given (a date of birth). */
export const EARLIEST_YEAR = 1950;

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
  /** Month and year menus in the calendar's caption, for a date far from today such as a date of birth. Years run from `min` (else 1950) to `max` (else 5 years ahead). */
  yearMenus?: boolean;
  required?: boolean; disabled?: boolean;
  "aria-describedby"?: string; "aria-invalid"?: boolean; "aria-label"?: string;
  className?: string;
};

/**
 * The shadcn date picker: a field-styled button that opens a react-day-picker calendar in a Radix Popover. The value is a YYYY-MM-DD string, posted under `name`.
 * The button shows the date as DD/MM/YYYY in every locale (issue #365).
 */
export function DatePicker({ id: idProp, name, value, onChange, min, max, highlight, highlightLabel, placeholder = "Pick a date", yearMenus = false, required, disabled, className, ...aria }: DatePickerProps) {
  const id = idProp || "date-" + useId().replaceAll(":", "");
  const [open, setOpen] = useState(false);
  const selected = parseIsoDate(value), from = parseIsoDate(min), to = parseIsoDate(max), marked = parseIsoDate(highlight);
  const label = fieldIsoDate(value);
  const first = from ?? (yearMenus ? new Date(EARLIEST_YEAR, 0, 1) : undefined), last = to ?? (yearMenus ? new Date(new Date().getFullYear() + 5, 11, 31) : undefined);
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
          captionLayout={yearMenus ? "dropdown" : "label"}
          modifiers={marked ? { highlight: marked } : undefined} modifiersClassNames={{ highlight: "ds-calendar__highlight" }}
          labels={marked && highlightLabel ? { labelDayButton: (date, modifiers) => `${date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}${modifiers.highlight ? `, ${highlightLabel}` : ""}${modifiers.selected ? ", selected" : ""}` } : undefined}
          footer={marked && highlightLabel ? <p className="ds-calendar__legend"><span className="ds-calendar__legend-mark" aria-hidden="true" />{highlightLabel}: {formatIsoDate(highlight!)}</p> : undefined}
          startMonth={first} endMonth={last} disabled={[...(from ? [{ before: from }] : []), ...(to ? [{ after: to }] : [])]}
          onSelect={date => { if (date) { onChange(localIsoDate(date)); setOpen(false); } }}
          className="ds-calendar"
          components={{ Chevron: ({ orientation }) => <Icon name={orientation === "left" ? "left" : orientation === "right" ? "right" : orientation === "up" ? "chevron-up" : "chevron"} size={16} /> }} />
      </PopoverContent>
    </Popover>
  );
}
