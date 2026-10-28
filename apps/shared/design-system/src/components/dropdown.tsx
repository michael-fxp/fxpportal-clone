"use client";
import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { Chevron, cx, normalizeOptions, useFloatingMenu, useOutside } from "./internal";
import type { NormalizedOption, Option } from "./internal";

export type DropdownProps = {
  options: readonly Option[];
  id?: string; name?: string;
  value?: string; defaultValue?: string; onChange?: (value: string) => void;
  placeholder?: string; required?: boolean; disabled?: boolean;
  "aria-describedby"?: string; "aria-invalid"?: boolean; "aria-label"?: string;
  className?: string;
};

/** The open list of a `Dropdown`. The selected option (`aria-selected`) also shows a check mark at the right edge. Split out so the markup can be tested without opening the menu. */
export function DropdownOptions({ id, items, current, index, iconSlot, onChoose }: { id: string; items: readonly NormalizedOption[]; current: string; index: number; iconSlot: (icon: ReactNode) => ReactNode; onChoose: (position: number) => void }) {
  return items.map((item, position) => (
    <div key={item.value} id={id + "-option-" + position} role="option"
      className={cx("fxp-dropdown__option", position === index && "is-highlighted")}
      aria-selected={item.value === current} aria-disabled={!!item.disabled}
      onPointerDown={event => event.preventDefault()} onClick={() => onChoose(position)}>
      {iconSlot(item.icon)}
      <span className="fxp-dropdown__label">{item.label}</span>
      {item.value === current && <Icon name="check" size={18} className="fxp-dropdown__check" />}
    </div>
  ));
}

/**
 * Single-select custom listbox. A hidden native select carries the value for forms and validation.
 * Supports arrow keys, Home/End, Enter/Space, Escape and type-to-select.
 * An option can carry an `icon` (any node, for example a provider logo): it shows left of the label in the list and in the trigger.
 */
export function Dropdown({ options, id: idProp, name, value, defaultValue = "", onChange, placeholder = "Select an option", required = false, disabled = false, className, ...aria }: DropdownProps) {
  const generated = useId(), id = idProp || "dropdown-" + generated.replaceAll(":", "");
  const items = normalizeOptions(options);
  const [inner, setInner] = useState(defaultValue);
  const current = value ?? inner;
  const [open, setOpen] = useState(false), [index, setIndex] = useState(-1), [labelId, setLabelId] = useState<string>();
  const root = useRef<HTMLDivElement>(null), select = useRef<HTMLSelectElement>(null), trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const search = useRef({ text: "", timer: 0 });
  const selectable = items.map((item, position) => ({ ...item, position })).filter(item => !item.disabled);
  const selected = items.find(item => item.value === current);
  const withIcons = items.some(item => item.icon);
  const iconSlot = (icon: ReactNode) => withIcons ? <span className="fxp-dropdown__icon" aria-hidden="true">{icon}</span> : null;

  useFloatingMenu(open, trigger, menu, 240, 300);
  useOutside(open, root, () => setOpen(false));
  useLayoutEffect(() => {
    const label = select.current?.labels?.[0];
    if (label) { if (!label.id) label.id = id + "-label"; setLabelId(label.id); } else setLabelId(undefined);
  });
  useEffect(() => {
    if (open) menu.current?.querySelector(".is-highlighted")?.scrollIntoView({ block: "nearest" });
  }, [open, index]);
  useEffect(() => {
    if (value !== undefined) return;
    const form = select.current?.form;
    if (!form) return;
    const reset = () => queueMicrotask(() => setInner(defaultValue));
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [value, defaultValue]);

  function openMenu(last = false) {
    if (disabled) return;
    const at = selectable.findIndex(item => item.value === current);
    setIndex(at >= 0 ? selectable[at].position : last ? selectable[selectable.length - 1]?.position ?? -1 : selectable[0]?.position ?? -1);
    setOpen(true);
  }
  function move(step: number, absolute?: number) {
    if (!selectable.length) return;
    const at = selectable.findIndex(item => item.position === index);
    const next = absolute !== undefined ? absolute : (at + step + selectable.length) % selectable.length;
    setIndex(selectable[next].position);
  }
  function choose(position: number) {
    const item = items[position];
    if (!item || item.disabled) return;
    setOpen(false);
    trigger.current?.focus();
    if (item.value !== current) { if (value === undefined) setInner(item.value); onChange?.(item.value); }
  }
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (["ArrowDown", "ArrowUp", "Home", "End", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      if (!open) {
        openMenu(event.key === "ArrowUp");
        if (event.key === "Home") setIndex(selectable[0]?.position ?? -1);
        if (event.key === "End") setIndex(selectable[selectable.length - 1]?.position ?? -1);
        return;
      }
      if (event.key === "ArrowDown") move(1);
      else if (event.key === "ArrowUp") move(-1);
      else if (event.key === "Home") move(0, 0);
      else if (event.key === "End") move(0, selectable.length - 1);
      else if (index >= 0) choose(index);
      return;
    }
    if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); return; }
    if (event.key === "Tab") { setOpen(false); return; }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (!open) openMenu();
      const state = search.current;
      state.text += event.key.toLowerCase();
      window.clearTimeout(state.timer);
      state.timer = window.setTimeout(() => { state.text = ""; }, 600);
      const match = selectable.find(item => item.label.toLowerCase().startsWith(state.text));
      if (match) setIndex(match.position);
    }
  }

  return (
    <div className={cx("fxp-dropdown", withIcons && "fxp-dropdown--icons", className)} ref={root}>
      <select ref={select} className="fxp-dropdown__native" id={id} name={name} required={required} disabled={disabled} tabIndex={-1} aria-hidden="true"
        aria-describedby={aria["aria-describedby"]} aria-invalid={aria["aria-invalid"]} value={current} onChange={() => {}} onFocus={() => trigger.current?.focus()}>
        <option value="">{placeholder}</option>
        {items.map(item => <option key={item.value} value={item.value} disabled={item.disabled}>{item.label}</option>)}
      </select>
      <button ref={trigger} type="button" id={id + "-trigger"} className={cx("fxp-dropdown__trigger", !current && "is-placeholder")}
        role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={id + "-menu"}
        aria-activedescendant={open && index >= 0 ? id + "-option-" + index : undefined}
        aria-labelledby={labelId ? labelId + " " + id + "-summary" : undefined}
        aria-label={labelId ? undefined : aria["aria-label"] || name || "Select an option"}
        aria-describedby={aria["aria-describedby"]} aria-invalid={aria["aria-invalid"] ?? false} aria-required={required}
        disabled={disabled} onClick={() => (open ? setOpen(false) : openMenu())} onKeyDown={onKeyDown}>
        {selected && iconSlot(selected.icon)}
        <span id={id + "-summary"} className="fxp-dropdown__summary">{selected?.label || placeholder}</span>
        <Chevron className="fxp-dropdown__arrow" />
      </button>
      <div ref={menu} id={id + "-menu"} className="fxp-dropdown__menu" role="listbox" hidden={!open}
        aria-labelledby={labelId} aria-label={labelId ? undefined : aria["aria-label"] || name || "Options"}>
        {open && <DropdownOptions id={id} items={items} current={current} index={index} iconSlot={iconSlot} onChoose={choose} />}
      </div>
    </div>
  );
}
