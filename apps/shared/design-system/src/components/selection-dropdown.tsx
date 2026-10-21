"use client";
import type { KeyboardEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { Checkbox } from "./checkbox";
import { Chevron, cx, normalizeOptions, useFloatingMenu, useOutside } from "./internal";
import type { Option } from "./internal";

export type SelectionDropdownProps = {
  label: string; options: readonly Option[];
  id?: string; name?: string;
  /** Allow several choices (checkbox menu with removable chips); otherwise a single-choice radio menu. */
  multiple?: boolean; maxSelections?: number;
  required?: boolean; help?: string; placeholder?: string; error?: string;
  value?: string | string[]; defaultValue?: string | string[];
  onChange?: (value: string | string[]) => void;
  /** Values that cannot be picked right now (for example the primary position in a secondary list). */
  disabledValues?: readonly string[];
  /** Lock the control: it shows the current choice but cannot be opened or changed. */
  disabled?: boolean;
  className?: string;
};

const toList = (value: string | string[] | undefined) => (Array.isArray(value) ? value : value ? [value] : []);

/** Radio or checkbox dropdown with removable chips. `onChange` gets a string (single) or a fresh string array (multiple). */
export function SelectionDropdown({ label, options, id: idProp, name, multiple = false, maxSelections = 3, required = false, help = "", placeholder, error = "", value, defaultValue, onChange, disabledValues = [], disabled = false, className }: SelectionDropdownProps) {
  const generated = useId(), id = idProp || "selection-" + generated.replaceAll(":", "");
  const items = normalizeOptions(options), limit = Math.max(1, Number(maxSelections) || 3);
  const shown = placeholder ?? (multiple ? "Select options" : "Select an option");
  const [inner, setInner] = useState(() => toList(defaultValue));
  const known = (list: string[]) => [...new Set(list.map(String))].filter(item => items.some(option => option.value === item)).slice(0, multiple ? limit : 1);
  const selected = known(value !== undefined ? toList(value) : inner);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null), control = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const focusFirst = useRef(false);
  const labelOf = (item: string) => items.find(option => option.value === item)?.label ?? item;

  useFloatingMenu(open, control, menu, 220, 280);
  useOutside(open, root, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const keyboard = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, [open]);
  useEffect(() => {
    if (!open || !focusFirst.current) return;
    focusFirst.current = false;
    const inputs = [...(menu.current?.querySelectorAll<HTMLInputElement>("input[data-selection-option]") ?? [])];
    const target = inputs.find(input => input.checked && !input.disabled) || inputs.find(input => !input.disabled);
    if (target) {
      target.focus({ preventScroll: true });
      const row = target.closest<HTMLElement>(".fxp-selection__option");
      if (row && menu.current) menu.current.scrollTop = Math.max(0, row.offsetTop - (menu.current.clientHeight - row.offsetHeight) / 2);
    }
  }, [open]);

  function commit(next: string[]) {
    const clean = known(next);
    if (clean.join("\u0000") === selected.join("\u0000")) return;
    if (value === undefined) setInner(clean);
    onChange?.(multiple ? [...clean] : clean[0] || "");
  }
  function onTriggerKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); focusFirst.current = true; setOpen(true); }
  }
  const summary = multiple ? (selected.length ? selected.map(labelOf).join(", ") : shown) : selected.length ? labelOf(selected[0]) : shown;
  const helpText = help || (multiple ? "Choose up to " + limit + " options." : "");
  const atLimit = multiple && selected.length >= limit;

  return (
    <div className={cx("fxp-selection", disabled && "is-disabled", className)} ref={root}>
      <label className="fxp-selection__label" id={id + "-label"} htmlFor={id}>{label}{required ? " *" : ""}</label>
      <div className="fxp-selection__control" ref={control}>
        <button ref={trigger} type="button" id={id} className="fxp-selection__trigger" disabled={disabled} aria-expanded={open && !disabled} aria-controls={id + "-menu"}
          aria-labelledby={id + "-label " + id + "-summary"} aria-describedby={id + "-help " + id + "-error"} aria-invalid={error ? true : false}
          onClick={() => { focusFirst.current = !open; setOpen(!open); }} onKeyDown={onTriggerKey}>
          <span id={id + "-summary"} className={cx("fxp-selection__summary", multiple && selected.length > 0 && "fxp-selection__summary--hidden")}>{summary}</span>
          <Chevron className="fxp-selection__arrow" />
        </button>
        <div className="fxp-selection__chips" hidden={!multiple || !selected.length}>
          {multiple && selected.map(item => (
            <span className="fxp-selection__chip" key={item}>
              <span>{labelOf(item)}</span>
              <button type="button" className="fxp-selection__remove" disabled={disabled} aria-label={"Remove " + labelOf(item)}
                onClick={() => { commit(selected.filter(other => other !== item)); trigger.current?.focus(); }}>
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true" focusable="false"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" /></svg>
              </button>
            </span>
          ))}
        </div>
      </div>
      <div id={id + "-help"} className="fxp-selection__help" hidden={!helpText}>{helpText}</div>
      <div id={id + "-error"} className="fxp-selection__error" aria-live="polite" hidden={!error}>{error}</div>
      <div ref={menu} id={id + "-menu"} className="fxp-selection__menu" role="group" aria-labelledby={id + "-label"} hidden={!open || disabled}>
        <div className="fxp-selection__status" aria-live="polite">{multiple ? selected.length + " of " + limit + " selected" + (atLimit ? " · Remove one to choose another." : "") : "Choose one option"}</div>
        {items.map((item, position) => {
          const checked = selected.includes(item.value);
          const disabled = !!item.disabled || disabledValues.includes(item.value) || (multiple && atLimit && !checked);
          if (multiple) {
            return (
              <Checkbox key={item.value} compact id={id + "-option-" + position} label={item.label} value={item.value} checked={checked} disabled={disabled}
                data-selection-option="true" wrapperClassName={cx("fxp-selection__option", checked && "is-selected")}
                onChange={event => commit(event.target.checked ? [...selected, item.value] : selected.filter(other => other !== item.value))} />
            );
          }
          return (
            <label key={item.value} className={cx("fxp-selection__option", checked && "is-selected")}>
              <input type="radio" id={id + "-option-" + position} name={id + "-options"} value={item.value} checked={checked} disabled={disabled} data-selection-option="true"
                onChange={() => { commit([item.value]); setOpen(false); trigger.current?.focus(); }} />
              <span>{item.label}</span>
            </label>
          );
        })}
      </div>
      {name && selected.map(item => <input key={item} type="hidden" name={name} value={item} />)}
    </div>
  );
}
