"use client";
import type { KeyboardEvent, ReactNode } from "react";
import { useId, useRef, useState } from "react";
import { Checkbox } from "./checkbox";
import { Icon } from "./icons";
import { Chevron, cx, normalizeOptions } from "./internal";
import type { Option } from "./internal";
import { keepMovedFocus, tabOutOf } from "./focus";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Label } from "./ui/label";
import { SourceTag } from "./source-tag";

export type SelectionDropdownProps = {
  label: string; options: readonly Option[];
  id?: string; name?: string;
  /** Allow several choices (checkbox menu with removable chips); otherwise a single-choice radio menu. */
  multiple?: boolean; maxSelections?: number;
  required?: boolean;
  /** The line under the control. Without it, several choices show "Choose up to N options."; null shows no line. */
  help?: string | null; placeholder?: string; error?: string;
  /** Issue #334: where the value came from ("from application"), shown as a small tag after the label. */
  source?: string;
  /** Issue #705: a note at the end of the label row (the passport counter "2 / 5 max"). */
  labelAside?: ReactNode;
  /** Issue #705: a small tag after an option's label in the menu, by value (the EU tag on EU passports). Not shown on the chosen chips. */
  optionTags?: Readonly<Record<string, string>>;
  value?: string | string[]; defaultValue?: string | string[];
  onChange?: (value: string | string[]) => void;
  /** Values that cannot be picked right now (for example the primary position in a secondary list). */
  disabledValues?: readonly string[];
  /**
   * Options that cannot be picked right now, each with its reason shown under the label (issue #360: a blocked position pair). They stay focusable and read as unavailable
   * (`aria-disabled`), so a screen reader hears why. A chosen value is never blocked.
   */
  disabledReasons?: Readonly<Record<string, string>>;
  /** A tag before each chosen value's chip, in order (issue #360: Primary, then Secondary). */
  chipTags?: readonly string[];
  /**
   * How much of `maxSelections` the choice uses, when that is not one per value (issue #360: LW and RW share one slot). The caller then blocks options itself with
   * `disabledReasons`; the menu does not grey out the rest at the limit.
   */
  selectionCount?: number;
  /** Lock the control: it shows the current choice but cannot be opened or changed. */
  disabled?: boolean;
  /** A search box at the top of the menu that filters the options by label (for long lists such as countries). */
  searchable?: boolean;
  className?: string;
};

const toList = (value: string | string[] | undefined) => (Array.isArray(value) ? value : value ? [value] : []);

/** Radio or checkbox dropdown with removable chips, on the shadcn/Radix Popover. `onChange` gets a string (single) or a fresh string array (multiple). */
export function SelectionDropdown({ label, options, id: idProp, name, multiple = false, maxSelections = 3, required = false, help = "", placeholder, error = "", value, defaultValue, onChange, disabledValues = [], disabledReasons = {}, chipTags = [], selectionCount, disabled = false, searchable = false, source, labelAside, optionTags, className }: SelectionDropdownProps) {
  const generated = useId(), id = idProp || "selection-" + generated.replaceAll(":", "");
  const items = normalizeOptions(options), limit = Math.max(1, Number(maxSelections) || 3);
  const shown = placeholder ?? (multiple ? "Select options" : "Select an option");
  const [inner, setInner] = useState(() => toList(defaultValue));
  const known = (list: string[]) => [...new Set(list.map(String))].filter(item => items.some(option => option.value === item)).slice(0, multiple ? (selectionCount === undefined ? limit : items.length) : 1);
  const selected = known(value !== undefined ? toList(value) : inner);
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase(), shownItems = needle ? items.filter(item => item.label.toLowerCase().includes(needle)) : items;
  const search = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const labelOf = (item: string) => items.find(option => option.value === item)?.label ?? item;

  /** On opening, focus the chosen option (or the first one that can be picked) and scroll it to the middle of the list. */
  function focusChoice() {
    if (searchable) { search.current?.focus({ preventScroll: true }); return; }
    const inputs = [...(menu.current?.querySelectorAll<HTMLInputElement>("input[data-selection-option]") ?? [])];
    const target = inputs.find(input => input.checked && !input.disabled) || inputs.find(input => !input.disabled);
    if (!target) return;
    target.focus({ preventScroll: true });
    const row = target.closest<HTMLElement>(".fxp-selection__option");
    // Radix sizes the list (its available height) after this first focus, so centre the row once it has.
    const centre = () => { if (row && menu.current) menu.current.scrollTop = Math.max(0, row.offsetTop - (menu.current.clientHeight - row.offsetHeight) / 2); };
    centre();
    requestAnimationFrame(() => requestAnimationFrame(centre));
  }

  function commit(next: string[]) {
    const clean = known(next);
    if (clean.join("\u0000") === selected.join("\u0000")) return;
    if (value === undefined) setInner(clean);
    onChange?.(multiple ? [...clean] : clean[0] || "");
  }
  function onTriggerKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); }
  }
  const summary = multiple ? (selected.length ? selected.map(labelOf).join(", ") : shown) : selected.length ? labelOf(selected[0]) : shown;
  const helpText = help === null ? "" : help || (multiple ? "Choose up to " + limit + " options." : "");
  const used = selectionCount ?? selected.length, atLimit = multiple && used >= limit;

  return (
    <Popover open={open && !disabled} onOpenChange={next => { setOpen(next); if (!next) setQuery(""); }}>
      <div className={cx("fxp-selection", disabled && "is-disabled", className)} ref={root}>
        {labelAside
          ? <div className="fxp-selection__head"><Label className="fxp-selection__label" id={id + "-label"} htmlFor={id}>{label}{required ? " *" : ""}{source && <SourceTag>{source}</SourceTag>}</Label><span className="fxp-selection__aside">{labelAside}</span></div>
          : <Label className="fxp-selection__label" id={id + "-label"} htmlFor={id}>{label}{required ? " *" : ""}{source && <SourceTag>{source}</SourceTag>}</Label>}
        <PopoverAnchor asChild>
          <div className="fxp-selection__control">
            <PopoverTrigger asChild>
              <button ref={trigger} type="button" id={id} className="fxp-selection__trigger" disabled={disabled} aria-haspopup={undefined} aria-expanded={open && !disabled} aria-controls={id + "-menu"}
                aria-labelledby={id + "-label " + id + "-summary"} aria-describedby={id + "-help " + id + "-error"} aria-invalid={error ? true : false} onKeyDown={onTriggerKey}>
                <span id={id + "-summary"} className={cx("fxp-selection__summary", multiple && selected.length > 0 && "fxp-selection__summary--hidden")}>{summary}</span>
                <Chevron className="fxp-selection__arrow" />
              </button>
            </PopoverTrigger>
            <div className="fxp-selection__chips" hidden={!multiple || !selected.length}>
              {multiple && selected.map((item, index) => (
                <span className="fxp-selection__chip" key={item}>
                  {chipTags[index] && <span className="fxp-selection__chip-tag">{chipTags[index]}</span>}
                  <span>{labelOf(item)}</span>
                  <button type="button" className="fxp-selection__remove" disabled={disabled} aria-label={"Remove " + labelOf(item)}
                    onClick={() => { commit(selected.filter(other => other !== item)); trigger.current?.focus(); }}>
                    <Icon name="close" size={12} weight="bold" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </PopoverAnchor>
        <div id={id + "-help"} className="fxp-selection__help" hidden={!helpText}>{helpText}</div>
        <div id={id + "-error"} className="fxp-selection__error" aria-live="polite" hidden={!error}>{error}</div>
        <PopoverContent ref={menu} id={id + "-menu"} className="fxp-selection__menu" role="group" aria-labelledby={id + "-label"} side="bottom" align="start" sideOffset={6} collisionPadding={12}
          onOpenAutoFocus={event => { event.preventDefault(); focusChoice(); }}
          onKeyDown={event => { if (tabOutOf(event, menu.current, trigger.current, { after: root.current })) setOpen(false); }}
          onCloseAutoFocus={event => keepMovedFocus(event, menu.current)}
          onInteractOutside={event => { if (root.current?.contains(event.target as Node)) event.preventDefault(); }}>
          <div className="fxp-selection__status" aria-live="polite">{multiple ? used + " of " + limit + " selected" + (atLimit ? " · Remove one to choose another." : "") : "Choose one option"}</div>
          {searchable && (
            <input ref={search} type="search" className="fxp-selection__search" value={query} placeholder="Search" aria-label={"Search " + label} aria-controls={id + "-menu"} autoComplete="off"
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); menu.current?.querySelector<HTMLInputElement>("input[data-selection-option]:not(:disabled)")?.focus(); } }} />
          )}
          {searchable && !shownItems.length && <div className="fxp-selection__empty">No match for "{query.trim()}".</div>}
          {shownItems.map((item, index) => {
            const position = items.indexOf(item);
            const heading = item.group && item.group !== shownItems[index - 1]?.group
              ? <div className="fxp-selection__group" role="presentation" key={"group-" + item.group}>{item.group}</div> : null;
            const checked = selected.includes(item.value);
            const disabled = !!item.disabled || disabledValues.includes(item.value) || (multiple && selectionCount === undefined && atLimit && !checked);
            const reason = checked ? "" : disabledReasons[item.value] ?? "";
            if (multiple) {
              return [heading,
                <Checkbox key={item.value} compact id={id + "-option-" + position} label={optionTags?.[item.value] ? <>{item.label}<span className="fxp-selection__tag">{optionTags[item.value]}</span></> : item.label} description={reason || undefined} value={item.value} checked={checked} disabled={disabled}
                  aria-disabled={reason ? true : undefined} data-selection-option="true" wrapperClassName={cx("fxp-selection__option", checked && "is-selected", reason && "is-blocked")}
                  onChange={event => { if (!reason) commit(event.target.checked ? [...selected, item.value] : selected.filter(other => other !== item.value)); }} />];
            }
            return [heading,
              <Label key={item.value} className={cx("fxp-selection__option", checked && "is-selected")}>
                <input type="radio" id={id + "-option-" + position} name={id + "-options"} value={item.value} checked={checked} disabled={disabled} data-selection-option="true"
                  onChange={() => { commit([item.value]); setOpen(false); }} />
                <span>{item.label}</span>
              </Label>];
          })}
        </PopoverContent>
        {name && selected.map(item => <input key={item} type="hidden" name={name} value={item} />)}
      </div>
    </Popover>
  );
}
