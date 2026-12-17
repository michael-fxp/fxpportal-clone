"use client";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Ref } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";
import { Label } from "./ui/label";

/** One suggestion under the field. Disabled ones are listed but cannot be chosen. */
export type SearchResult = { id: string; label: string; icon?: IconName; hint?: string; disabled?: boolean };

export type SearchFieldProps = {
  /** Suggestions shown under the field while it has focus. Arrow keys move, Enter or a click chooses. */
  results?: readonly SearchResult[]; onSelectResult?: (id: string) => void; emptyText?: string;
  value: string; onChange: (value: string) => void;
  /** Called when Enter is pressed. */
  onSubmit?: (value: string) => void;
  placeholder?: string;
  /** The most characters the field takes, so people see the limit while they type. */
  maxLength?: number;
  /** Accessible name; the field shows no visible label. */
  label?: string;
  /** `filled` is a grey pill; `outline` is a white pill with a border. */
  variant?: "filled" | "outline";
  /** Key that focuses the field from anywhere: a single key such as "/", or "mod+k" for Cmd/Ctrl+K. `null` disables it. */
  shortcut?: string | null;
  /** Text shown in the shortcut badge. Defaults from `shortcut`; `null` hides it. */
  hint?: string | null;
  invalid?: boolean; disabled?: boolean;
  /** Force a visual state, for documentation and visual tests. */
  state?: "hover" | "focus";
  /** On narrow screens (the navbar breakpoint, 700px and below) show only a search icon button; a tap or the shortcut opens the field over the bar, and it closes again when it is left empty. */
  collapsible?: boolean;
  id?: string; name?: string; className?: string; inputRef?: Ref<HTMLInputElement>;
};

const defaultHint = (shortcut: string | null) => (shortcut === null ? null : shortcut.startsWith("mod+") ? "⌘" + shortcut.slice(4).toUpperCase() : shortcut);

/**
 * Pill search box with a search icon, an optional shortcut badge and a clear button once there is text.
 * Escape clears the text, or leaves the field when it is already empty.
 */
export function SearchField({ value, onChange, onSubmit, placeholder = "Search", maxLength, label = "Search", variant = "filled", shortcut = "/", hint, invalid = false, disabled = false, state, id: idProp, name, className, inputRef, results, onSelectResult, emptyText = "No matches", collapsible = false }: SearchFieldProps) {
  const generated = useId(), id = idProp || "search-" + generated.replaceAll(":", "");
  const local = useRef<HTMLInputElement | null>(null);
  const [focused, setFocused] = useState(false), [active, setActive] = useState(-1), [open, setOpen] = useState(false);
  /** Shows the field when it is collapsed to the icon, then focuses it in the same tap so phones raise the keyboard. */
  const openAndFocus = () => { flushSync(() => setOpen(true)); local.current?.focus(); };
  const listed = !!results && focused && !disabled;
  const firstEnabled = (from: number, step: 1 | -1) => { if (!results?.length) return -1; for (let n = 0; n < results.length; n++) { const i = (from + step * (n + 1) + results.length * 2) % results.length; if (!results[i].disabled) return i; } return -1; };
  useEffect(() => { setActive(results ? firstEnabled(-1, 1) : -1); }, [value, results?.length]);
  const choose = (item: SearchResult) => { if (item.disabled) return; onSelectResult?.(item.id); local.current?.blur(); setFocused(false); setOpen(false); };
  const badge = hint === undefined ? defaultHint(shortcut) : hint;
  useEffect(() => {
    if (!shortcut || disabled) return;
    const withMod = shortcut.startsWith("mod+"), key = withMod ? shortcut.slice(4) : shortcut;
    const focus = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== key.toLowerCase()) return;
      if (withMod ? !(event.metaKey || event.ctrlKey) : event.metaKey || event.ctrlKey || event.altKey || (event.target as HTMLElement).closest("input,textarea,select,[contenteditable]")) return;
      if (local.current?.offsetParent) { event.preventDefault(); local.current.focus(); }
      else if (collapsible && local.current) { event.preventDefault(); openAndFocus(); }
    };
    document.addEventListener("keydown", focus);
    return () => document.removeEventListener("keydown", focus);
  }, [shortcut, disabled, collapsible]);
  function setRefs(node: HTMLInputElement | null) {
    local.current = node;
    if (typeof inputRef === "function") inputRef(node); else if (inputRef) inputRef.current = node;
  }
  return (
    <div className={cx("search-field", invalid && "is-invalid", className)} role="search" aria-label={label} data-variant={variant} data-state={state} data-filled={value ? "" : undefined} data-disabled={disabled ? "" : undefined} data-collapsible={collapsible ? "" : undefined} data-open={collapsible && open ? "" : undefined}>
      {collapsible && <button type="button" className="search-field__toggle app-icon-button" aria-label={label} aria-expanded={open} disabled={disabled} onClick={openAndFocus}><Icon name="search" size={20} /></button>}
      <Icon name="search" size={20} />
      <Label className="sr-only" htmlFor={id}>{label}</Label>
      <input ref={setRefs} id={id} name={name} type="search" value={value} placeholder={placeholder} maxLength={maxLength} disabled={disabled} aria-invalid={invalid || undefined} autoComplete="off"
        onChange={event => { setFocused(true); onChange(event.target.value); }}
        {...(results ? { role: "combobox", "aria-expanded": listed, "aria-controls": `${id}-results`, "aria-autocomplete": "list" as const, "aria-activedescendant": listed && active >= 0 ? `${id}-result-${active}` : undefined } : {})}
        onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => { setFocused(false); if (!local.current?.value || document.activeElement !== local.current) setOpen(false); }, 120)}
        onKeyDown={event => {
          if (results && event.key === "ArrowDown") { event.preventDefault(); setFocused(true); setActive(firstEnabled(active, 1)); }
          else if (results && event.key === "ArrowUp") { event.preventDefault(); setActive(firstEnabled(active, -1)); }
          else if (event.key === "Enter") { if (results && listed && active >= 0) { event.preventDefault(); choose(results[active]); } else onSubmit?.(value); }
          else if (event.key === "Escape") { if (value) onChange(""); else event.currentTarget.blur(); }
        }} />
      {value
        ? <button type="button" className="search-field__clear" aria-label="Clear search" disabled={disabled} onClick={() => { onChange(""); local.current?.focus(); }}><Icon name="close" size={10} weight="bold" /></button>
        : badge && <kbd aria-hidden="true">{badge}</kbd>}
      {listed && (
        <ul className="search-field__results" id={`${id}-results`} role="listbox" aria-label={`${label} suggestions`}>
          {results!.length === 0 && <li className="search-field__empty" role="presentation">{emptyText}</li>}
          {results!.map((item, index) => (
            <li key={item.id} id={`${id}-result-${index}`} role="option" aria-selected={index === active} aria-disabled={item.disabled || undefined} className={cx(index === active && "is-active", item.disabled && "is-disabled")}
              onMouseDown={event => { event.preventDefault(); choose(item); }} onMouseEnter={() => { if (!item.disabled) setActive(index); }}>
              {item.icon && <Icon name={item.icon} size={18} />}<span>{item.label}</span>{item.hint && <small>{item.hint}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
