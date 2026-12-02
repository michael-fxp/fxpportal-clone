"use client";
import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Icon } from "./icons";
import { Switch as SwitchPrimitive } from "./ui/switch";
import { placeThumb } from "./internal";
import { cx } from "./utils";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { useFormReset } from "./form-reset";
import { Slider } from "./ui/slider";

/** On/off switch on the shadcn/Radix Switch. */
/** `status`: when given (even ""), a persistent `role="status"` region beside the switch; only its text changes (for example "Saving…"), so screen readers announce it. */
export function Switch({ checked, onChange, label, disabled = false, status }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean; status?: string }) {
  const button = useRef<HTMLButtonElement>(null), resetting = useFormReset(button);
  const control = <SwitchPrimitive ref={button} checked={checked} onCheckedChange={next => { if (!resetting.current) onChange(next); }} aria-label={label} className="ds-switch" disabled={disabled} />;
  if (status === undefined) return control;
  return <span className="ds-switch-field"><span role="status" className="ds-switch-field__status">{status}</span>{control}</span>;
}

/**
 * One choice on attached equal-width buttons (shadcn/Radix ToggleGroup), styled like `JoinedButtonGroup` with a gold fill on the chosen one. Clicking the chosen option again clears it when `clearable`.
 * `size="sm"` is 32px tall, the height of a small `Button`, for a toolbar of small buttons.
 */
export function SegmentedControl<T extends string>({ options, value, onChange, label, clearable = true, disabled = false, size = "md" }: {
  options: readonly { value: T; label: string }[]; value: T | ""; onChange: (value: T | "") => void; label: string; clearable?: boolean; disabled?: boolean; size?: "md" | "sm";
}) {
  return (
    <ToggleGroup type="single" className={`fxp-joined-group ds-segmented${size === "sm" ? " ds-segmented--sm" : ""}`} aria-label={label} value={value} disabled={disabled}
      onValueChange={next => { if (next || clearable) onChange(next as T | ""); }}>
      {options.map(option => <ToggleGroupItem key={option.value} value={option.value}>{option.label}</ToggleGroupItem>)}
    </ToggleGroup>
  );
}

/**
 * Two-handle range slider on the shadcn/Radix Slider; the handles never cross (Radix `preserveThumbOrder`). Radix applies
 * Home/End to the whole slider (Home moves the first thumb, End the last), so those two keys move only the focused thumb
 * here, stopping at the other one, as the two range inputs did.
 */
export function RangeSlider({ min, max, value, onChange, labels = ["Minimum", "Maximum"], disabled = false }: {
  min: number; max: number; value: readonly [number, number]; onChange: (value: [number, number]) => void; labels?: readonly [string, string]; disabled?: boolean;
}) {
  const root = useRef<HTMLSpanElement>(null), resetting = useFormReset(root);
  function onKey(thumb: 0 | 1, event: KeyboardEvent<HTMLSpanElement>) {
    if (event.key !== "Home" && event.key !== "End") return;
    event.preventDefault(); // Skips Radix's own Home/End.
    const placed = placeThumb(value, thumb, event.key === "Home" ? min : max, min, max);
    if (placed[0] !== value[0] || placed[1] !== value[1]) onChange(placed);
  }
  return (
    <Slider ref={root} className="ds-range" trackClassName="ds-range__track" thumbClassName="ds-range__thumb" thumbLabels={labels} aria-disabled={disabled || undefined}
      min={min} max={max} value={[...value]} disabled={disabled} preserveThumbOrder
      thumbProps={index => ({ onKeyDown: event => onKey(index as 0 | 1, event) })}
      onValueChange={next => { if (!resetting.current) onChange([next[0], next[1]]); }} />
  );
}

/** Free-text tags with suggestions. Enter or comma adds the typed text; Backspace on an empty box removes the last tag. */
export function TagInput({ values, onChange, suggestions = [], placeholder = "Search or add…", label, disabled = false }: {
  values: readonly string[]; onChange: (values: string[]) => void; suggestions?: readonly string[]; placeholder?: string; label: string; disabled?: boolean;
}) {
  const [text, setText] = useState(""), [focused, setFocused] = useState(false), id = useId().replaceAll(":", "");
  const taken = new Set(values.map(value => value.toLowerCase())), needle = text.trim().toLowerCase();
  const shown = suggestions.filter(item => !taken.has(item.toLowerCase()) && (!needle || item.toLowerCase().includes(needle))).slice(0, 8);
  function add(value: string) {
    const clean = value.trim();
    if (clean && !taken.has(clean.toLowerCase())) onChange([...values, clean]);
    setText("");
  }
  return (
    <div className={cx("ds-tags", disabled && "is-disabled")}>
      {values.length > 0 && <ul className="ds-tags__list">{values.map(value => (
        <li key={value}><span>{value}</span><button type="button" aria-label={`Remove ${value}`} disabled={disabled} onClick={() => onChange(values.filter(item => item !== value))}><Icon name="close" size={10} weight="bold" /></button></li>
      ))}</ul>}
      <input value={text} placeholder={placeholder} aria-label={label} disabled={disabled} role="combobox" aria-expanded={focused && shown.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list"
        onChange={event => setText(event.target.value)} onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 120)}
        onKeyDown={event => {
          if (event.key === "Enter" || event.key === ",") { event.preventDefault(); if (text.trim()) add(text); }
          else if (event.key === "Backspace" && !text && values.length) onChange(values.slice(0, -1));
        }} />
      {focused && shown.length > 0 && <ul className="ds-tags__menu" id={`${id}-list`} role="listbox">{shown.map(item => <li key={item} role="option" aria-selected="false" onMouseDown={event => { event.preventDefault(); add(item); }}>{item}</li>)}</ul>}
    </div>
  );
}
