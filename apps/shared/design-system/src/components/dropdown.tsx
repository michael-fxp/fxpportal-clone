"use client";
import type { ReactNode } from "react";
import { createContext, useContext, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { Chevron, cx, normalizeOptions } from "./internal";
import type { NormalizedOption, Option } from "./internal";
import { tabTarget } from "./focus";
import { useFormReset } from "./form-reset";
import { Select, SelectContent, SelectItem, SelectItemText, SelectTrigger } from "./ui/select";

export type DropdownProps = {
  options: readonly Option[];
  id?: string; name?: string;
  value?: string; defaultValue?: string; onChange?: (value: string) => void;
  placeholder?: string; required?: boolean; disabled?: boolean;
  "aria-describedby"?: string; "aria-invalid"?: boolean; "aria-label"?: string;
  /** The id of a visible label outside a `<label>` (for example a filter's caption). The trigger is named by it, then the chosen option (issue #153). */
  "aria-labelledby"?: string;
  className?: string;
  /** A class on the open list, which is portaled out of the trigger's parent (for example to size it for short options). */
  menuClassName?: string;
  /** `ghost` (plan 0106): no border or fill, the value reads as plain text with a chevron, a hover fill and a focus ring, for a property row. Same Radix Select, keys and ARIA. */
  variant?: "default" | "ghost";
  /** `sm` is a shorter trigger with 13px text. */
  size?: "md" | "sm";
};

/** True inside the open Radix Select of a `Dropdown`: the rows become Radix items. */
const InSelect = createContext(false);
/** Radix Select keeps "" for "nothing chosen", so an option whose value is "" is carried under this key. */
const EMPTY = "\u0000empty";
const toKey = (value: string) => (value === "" ? EMPTY : value);

/** The open list of a `Dropdown`. The selected option (`aria-selected`) also shows a check mark at the right edge. Split out so the markup can be tested without opening the menu. */
export function DropdownOptions({ id, items, current, index, iconSlot, onChoose }: { id: string; items: readonly NormalizedOption[]; current: string; index: number; iconSlot: (icon: ReactNode) => ReactNode; onChoose: (position: number) => void }) {
  const inSelect = useContext(InSelect);
  return items.map((item, position) => {
    const check = item.value === current && <Icon name="check" size={18} className="fxp-dropdown__check" />;
    if (inSelect) return (
      <SelectItem key={item.value} id={id + "-option-" + position} value={toKey(item.value)} textValue={item.label} disabled={item.disabled} className="fxp-dropdown__option">
        {iconSlot(item.icon)}
        <SelectItemText asChild><span className="fxp-dropdown__label">{item.label}</span></SelectItemText>
        {check}
      </SelectItem>
    );
    return (
      <div key={item.value} id={id + "-option-" + position} role="option"
        className={cx("fxp-dropdown__option", position === index && "is-highlighted")}
        aria-selected={item.value === current} aria-disabled={!!item.disabled}
        onPointerDown={event => event.preventDefault()} onClick={() => onChoose(position)}>
        {iconSlot(item.icon)}
        <span className="fxp-dropdown__label">{item.label}</span>
        {check}
      </div>
    );
  });
}

/**
 * How the open list is named: by the same label as the trigger (a `<label>` for the field, else the caller's `aria-labelledby`), else its `aria-label` or name, else "Options".
 * Issue #153 PR C: a Dropdown named only by `aria-labelledby` used to name its list "Options".
 */
export function listNaming(labelId: string | undefined, labelledBy: string | undefined, label: string | undefined): { "aria-labelledby"?: string; "aria-label"?: string } {
  const by = labelId || labelledBy;
  return by ? { "aria-labelledby": by } : { "aria-label": label || "Options" };
}

/**
 * Single-select listbox on the shadcn/Radix Select. A hidden native select carries the value, the name, the label and
 * validation for forms; Radix handles opening, arrow keys, Home/End, Enter/Space, Escape, type-to-select and placement.
 * An option can carry an `icon` (any node, for example a provider logo): it shows left of the label in the list and in the trigger.
 */
export function Dropdown({ options, id: idProp, name, value, defaultValue = "", onChange, placeholder = "Select an option", required = false, disabled = false, className, menuClassName, variant = "default", size = "md", ...aria }: DropdownProps) {
  const generated = useId(), id = idProp || "dropdown-" + generated.replaceAll(":", "");
  const items = normalizeOptions(options);
  const [inner, setInner] = useState(defaultValue);
  const current = value ?? inner;
  const [open, setOpen] = useState(false), [labelId, setLabelId] = useState<string>();
  const select = useRef<HTMLSelectElement>(null), trigger = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null), tabTo = useRef<HTMLElement | null>(null);
  const selected = items.find(item => item.value === current);
  const withIcons = items.some(item => item.icon);
  const iconSlot = (icon: ReactNode) => withIcons ? <span className="fxp-dropdown__icon" aria-hidden="true">{icon}</span> : null;

  useLayoutEffect(() => {
    const label = select.current?.labels?.[0];
    if (label) { if (!label.id) label.id = id + "-label"; setLabelId(label.id); } else setLabelId(undefined);
  });
  // A form reset puts an uncontrolled Dropdown back to its default without calling onChange; Radix's own reset report is ignored.
  const resetting = useFormReset(select, () => { if (value === undefined) setInner(defaultValue); });

  function choose(key: string | undefined) {
    if (resetting.current || !key) return;
    const next = key === EMPTY ? "" : key;
    if (next !== current) { if (value === undefined) setInner(next); onChange?.(next); }
  }

  return (
    <div className={cx("fxp-dropdown", withIcons && "fxp-dropdown--icons", variant === "ghost" && "fxp-dropdown--ghost", size === "sm" && "fxp-dropdown--sm", className)}>
      <select ref={select} className="fxp-dropdown__native" id={id} name={name} required={required} disabled={disabled} tabIndex={-1} aria-hidden="true"
        aria-describedby={aria["aria-describedby"]} aria-invalid={aria["aria-invalid"]} value={current} onChange={() => {}} onFocus={() => trigger.current?.focus()}>
        <option value="">{placeholder}</option>
        {items.map(item => <option key={item.value} value={item.value} disabled={item.disabled}>{item.label}</option>)}
      </select>
      {/* "" means nothing chosen, unless an option has the value "": then that option is chosen. */}
      <Select value={current === "" && !items.some(item => item.value === "") ? "" : toKey(current)} onValueChange={choose} open={open} onOpenChange={setOpen} disabled={disabled}>
        <SelectTrigger ref={trigger} id={id + "-trigger"} className={cx("fxp-dropdown__trigger", !current && "is-placeholder")}
          aria-labelledby={labelId || aria["aria-labelledby"] ? (labelId || aria["aria-labelledby"]) + " " + id + "-summary" : undefined}
          aria-label={labelId || aria["aria-labelledby"] ? undefined : aria["aria-label"] || name || "Select an option"}
          aria-describedby={aria["aria-describedby"]} aria-invalid={aria["aria-invalid"] ?? false} aria-required={required}>
          {selected && iconSlot(selected.icon)}
          <span id={id + "-summary"} className="fxp-dropdown__summary">{selected?.label || placeholder}</span>
          <Chevron className="fxp-dropdown__arrow" />
        </SelectTrigger>
        {/* Radix Select swallows Tab and traps focus; like before, Tab closes the list and focus moves on from the trigger once it has closed. */}
        <SelectContent ref={list} className={cx("fxp-dropdown__menu", withIcons && "fxp-dropdown__menu--icons", variant === "ghost" && "fxp-dropdown__menu--ghost", menuClassName)} viewportClassName="fxp-dropdown__list" side="bottom" sideOffset={6} collisionPadding={12}
          onKeyDown={event => {
            const target = tabTarget(event, list.current, trigger.current, { anywhere: true, backPastTrigger: true });
            if (!target) return;
            event.preventDefault(); tabTo.current = target; setOpen(false);
          }}
          onCloseAutoFocus={event => { const target = tabTo.current; tabTo.current = null; if (target) { event.preventDefault(); target.focus(); } }}
          {...listNaming(labelId, aria["aria-labelledby"], aria["aria-label"] || name)}>
          <InSelect.Provider value={true}>
            <DropdownOptions id={id} items={items} current={current} index={-1} iconSlot={iconSlot} onChoose={position => choose(items[position].value)} />
          </InSelect.Provider>
        </SelectContent>
      </Select>
    </div>
  );
}
