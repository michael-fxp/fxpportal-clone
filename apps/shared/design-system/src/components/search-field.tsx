"use client";
import { useEffect, useId, useRef } from "react";
import type { Ref } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";

export type SearchFieldProps = {
  value: string; onChange: (value: string) => void;
  /** Called when Enter is pressed. */
  onSubmit?: (value: string) => void;
  placeholder?: string;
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
  id?: string; name?: string; className?: string; inputRef?: Ref<HTMLInputElement>;
};

const defaultHint = (shortcut: string | null) => (shortcut === null ? null : shortcut.startsWith("mod+") ? "⌘" + shortcut.slice(4).toUpperCase() : shortcut);

/**
 * Pill search box with a search icon, an optional shortcut badge and a clear button once there is text.
 * Escape clears the text, or leaves the field when it is already empty.
 */
export function SearchField({ value, onChange, onSubmit, placeholder = "Search", label = "Search", variant = "filled", shortcut = "/", hint, invalid = false, disabled = false, state, id: idProp, name, className, inputRef }: SearchFieldProps) {
  const generated = useId(), id = idProp || "search-" + generated.replaceAll(":", "");
  const local = useRef<HTMLInputElement | null>(null);
  const badge = hint === undefined ? defaultHint(shortcut) : hint;
  useEffect(() => {
    if (!shortcut || disabled) return;
    const withMod = shortcut.startsWith("mod+"), key = withMod ? shortcut.slice(4) : shortcut;
    const focus = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== key.toLowerCase()) return;
      if (withMod ? !(event.metaKey || event.ctrlKey) : event.metaKey || event.ctrlKey || event.altKey || (event.target as HTMLElement).closest("input,textarea,select,[contenteditable]")) return;
      if (local.current?.offsetParent) { event.preventDefault(); local.current.focus(); }
    };
    document.addEventListener("keydown", focus);
    return () => document.removeEventListener("keydown", focus);
  }, [shortcut, disabled]);
  function setRefs(node: HTMLInputElement | null) {
    local.current = node;
    if (typeof inputRef === "function") inputRef(node); else if (inputRef) inputRef.current = node;
  }
  return (
    <div className={cx("search-field", invalid && "is-invalid", className)} role="search" data-variant={variant} data-state={state} data-filled={value ? "" : undefined} data-disabled={disabled ? "" : undefined}>
      <Icon name="search" size={20} />
      <label className="sr-only" htmlFor={id}>{label}</label>
      <input ref={setRefs} id={id} name={name} type="search" value={value} placeholder={placeholder} disabled={disabled} aria-invalid={invalid || undefined} autoComplete="off"
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter") onSubmit?.(value);
          else if (event.key === "Escape") { if (value) onChange(""); else event.currentTarget.blur(); }
        }} />
      {value
        ? <button type="button" className="search-field__clear" aria-label="Clear search" disabled={disabled} onClick={() => { onChange(""); local.current?.focus(); }}><Icon name="close" size={10} weight="bold" /></button>
        : badge && <kbd aria-hidden="true">{badge}</kbd>}
    </div>
  );
}
