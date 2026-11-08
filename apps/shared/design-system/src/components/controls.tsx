"use client";
import { useId, useState } from "react";
import { Icon } from "./icons";
import { Switch as SwitchPrimitive } from "./ui/switch";
import { cx } from "./utils";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

/** On/off switch on the shadcn/Radix Switch. */
export function Switch({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }) {
  return <SwitchPrimitive checked={checked} onCheckedChange={onChange} aria-label={label} className="ds-switch" disabled={disabled} />;
}

/** One choice on attached equal-width buttons (shadcn/Radix ToggleGroup), styled like `JoinedButtonGroup` with a gold fill on the chosen one. Clicking the chosen option again clears it when `clearable`. */
export function SegmentedControl<T extends string>({ options, value, onChange, label, clearable = true, disabled = false }: {
  options: readonly { value: T; label: string }[]; value: T | ""; onChange: (value: T | "") => void; label: string; clearable?: boolean; disabled?: boolean;
}) {
  return (
    <ToggleGroup type="single" className="fxp-joined-group ds-segmented" aria-label={label} value={value} disabled={disabled}
      onValueChange={next => { if (next || clearable) onChange(next as T | ""); }}>
      {options.map(option => <ToggleGroupItem key={option.value} value={option.value}>{option.label}</ToggleGroupItem>)}
    </ToggleGroup>
  );
}

/** Two-handle range slider built from two range inputs; the handles never cross. */
export function RangeSlider({ min, max, value, onChange, labels = ["Minimum", "Maximum"], disabled = false }: {
  min: number; max: number; value: readonly [number, number]; onChange: (value: [number, number]) => void; labels?: readonly [string, string]; disabled?: boolean;
}) {
  const span = Math.max(1, max - min), left = ((value[0] - min) / span) * 100, right = ((value[1] - min) / span) * 100;
  return (
    <div className="ds-range" aria-disabled={disabled || undefined}>
      <div className="ds-range__track"><span style={{ left: `${left}%`, width: `${Math.max(0, right - left)}%` }} /></div>
      <input type="range" min={min} max={max} value={value[0]} aria-label={labels[0]} disabled={disabled} onChange={event => onChange([Math.min(Number(event.target.value), value[1]), value[1]])} />
      <input type="range" min={min} max={max} value={value[1]} aria-label={labels[1]} disabled={disabled} onChange={event => onChange([value[0], Math.max(Number(event.target.value), value[0])])} />
    </div>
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
