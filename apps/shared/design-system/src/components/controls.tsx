"use client";
import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Icon } from "./icons";
import { Switch as SwitchPrimitive } from "./ui/switch";
import { cx } from "./utils";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { Slider } from "./ui/slider";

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

/**
 * Two-handle range slider on the shadcn/Radix Slider; the handles never cross. Radix lets thumbs pass each other (swapping them)
 * and applies Home/End to the whole slider, so each thumb keeps its own role here: a move is clamped at the other thumb, and the
 * keys (arrows, Page Up/Down, Home/End) move only the focused thumb, as the two range inputs did.
 */
export function RangeSlider({ min, max, value, onChange, labels = ["Minimum", "Maximum"], disabled = false }: {
  min: number; max: number; value: readonly [number, number]; onChange: (value: [number, number]) => void; labels?: readonly [string, string]; disabled?: boolean;
}) {
  const active = useRef<0 | 1>(0), dragging = useRef(false), root = useRef<HTMLSpanElement>(null);
  const place = (thumb: 0 | 1, next: number): [number, number] => {
    const clamped = Math.min(max, Math.max(min, next));
    return thumb === 0 ? [Math.min(clamped, value[1]), value[1]] : [value[0], Math.max(clamped, value[0])];
  };
  function onKey(thumb: 0 | 1, event: KeyboardEvent<HTMLSpanElement>) {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[event.key];
    const next = event.key === "Home" ? min : event.key === "End" ? max : step !== undefined ? value[thumb] + step : undefined;
    if (next === undefined) return;
    event.preventDefault(); // Radix's own key handling would move the other thumb for Home/End.
    const placed = place(thumb, next);
    if (placed[0] !== value[0] || placed[1] !== value[1]) onChange(placed);
  }
  return (
    <Slider ref={root} className="ds-range" trackClassName="ds-range__track" thumbClassName="ds-range__thumb" thumbLabels={labels} aria-disabled={disabled || undefined}
      min={min} max={max} value={[...value]} disabled={disabled}
      // A drag belongs to the thumb nearest the press (the maximum on a tie, as the top range input was) until the pointer is released,
      // even if Radix hands focus to the other thumb on the way.
      onPointerDown={event => {
        const rect = root.current?.getBoundingClientRect();
        if (!rect || disabled) return;
        const at = min + ((event.clientX - rect.left) / Math.max(1, rect.width)) * (max - min);
        active.current = Math.abs(at - value[0]) < Math.abs(at - value[1]) ? 0 : 1;
        dragging.current = true;
        window.addEventListener("pointerup", () => {
          dragging.current = false;
          root.current?.querySelectorAll<HTMLElement>("[role=slider]")[active.current]?.focus();
        }, { once: true });
      }}
      thumbProps={index => ({ onFocus: () => { if (!dragging.current) active.current = index as 0 | 1; }, onKeyDown: event => onKey(index as 0 | 1, event) })}
      onValueChange={next => {
        // Radix sorts the values; the moved one is whichever is not the other thumb's current value.
        const other = value[active.current === 0 ? 1 : 0], moved = next[0] === other ? next[1] : next[0];
        const placed = place(active.current, moved);
        if (placed[0] !== value[0] || placed[1] !== value[1]) onChange(placed);
      }} />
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
