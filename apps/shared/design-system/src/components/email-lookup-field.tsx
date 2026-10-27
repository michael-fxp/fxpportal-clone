"use client";
import { useEffect, useId, useState } from "react";
import type { InputHTMLAttributes } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";

/** One contact the lookup found. `name` is shown first and may be empty, in which case the email is shown alone. */
export type EmailMatch = { id: string; name: string; email: string };

export type EmailLookupFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "onKeyDown"> & {
  value: string;
  onChange: (value: string) => void;
  /** "email" (the default) for an address; "text" for a name that looks contacts up the same way. A text field turns the browser's own autocomplete off unless `autoComplete` says otherwise, so the two lists do not overlap. */
  type?: "email" | "text";
  /** Matches for the typed text. The list opens under the field while it has focus, and shows nothing when empty. */
  matches: readonly EmailMatch[];
  /** True while the lookup runs; shows "Searching…" in the list. */
  searching?: boolean;
  /** Says what choosing a match does, on every row (for example "Fills first and last name"). */
  fillHint?: string;
  /** Called with the chosen match. The list closes; the caller decides what to fill. */
  onSelectMatch: (match: EmailMatch) => void;
};

/** The next active row for an arrow key, wrapping at both ends. Undefined for any other key. */
export function stepActive(active: number, key: string, count: number): number | undefined {
  if (!count) return undefined;
  if (key === "ArrowDown") return active + 1 >= count ? 0 : active + 1;
  if (key === "ArrowUp") return active <= 0 ? count - 1 : active - 1;
  return undefined;
}

/**
 * Email (or, with type "text", name) input with a list of the contacts that match it, under the field. Choosing a row (click, or Enter after the arrow keys) reports it through
 * `onSelectMatch`; Escape or leaving the field closes the list without changing anything. The input is a combobox with a listbox, so it works with
 * a keyboard and a screen reader. Styled by the surrounding form field (FormField or wizard-field), like Input.
 */
export function EmailLookupField({ value, onChange, type = "email", matches, searching = false, fillHint, onSelectMatch, className, id: idProp, onFocus, onBlur, autoComplete, ...input }: EmailLookupFieldProps) {
  const generated = useId(), id = idProp || "email-lookup-" + generated.replaceAll(":", "");
  const listId = `${id}-matches`, optionId = (index: number) => `${id}-match-${index}`;
  const [open, setOpen] = useState(false), [active, setActive] = useState(-1);
  const listed = open && (searching || matches.length > 0);
  // A new set of matches starts again at the first row, so Enter never picks a row the user did not see.
  const matchKey = matches.map(match => match.id).join(",");
  useEffect(() => { setActive(matches.length ? 0 : -1); }, [matchKey]);

  function choose(match: EmailMatch) {
    setOpen(false);
    onSelectMatch(match);
  }

  return (
    <div className={cx("email-lookup", className)}>
      <input
        {...input} id={id} type={type} autoComplete={autoComplete ?? (type === "email" ? "email" : "off")} value={value}
        role="combobox" aria-expanded={listed} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={listed && active >= 0 ? optionId(active) : undefined}
        onChange={event => { setOpen(true); onChange(event.target.value); }}
        onFocus={event => { setOpen(true); onFocus?.(event); }}
        onBlur={event => { setOpen(false); onBlur?.(event); }}
        onKeyDown={event => {
          if (event.key === "Escape" && listed) { event.preventDefault(); setOpen(false); }
          else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            if (!matches.length) return;
            event.preventDefault();
            setOpen(true);
            setActive(stepActive(active, event.key, matches.length) ?? active);
          } else if (event.key === "Enter" && listed && active >= 0) { event.preventDefault(); choose(matches[active]); }
        }}
      />
      <span className="sr-only" role="status">{searching ? "Searching for contacts" : listed && matches.length ? `${matches.length} found. Use the arrow keys to choose one.` : ""}</span>
      {listed && (
        <ul className="email-lookup__results" id={listId} role="listbox" aria-label="Contacts found">
          {searching && <li className="email-lookup__note" role="presentation">Searching…</li>}
          {matches.map((match, index) => (
            <li key={match.id} id={optionId(index)} role="option" aria-selected={index === active} className={cx("email-lookup__option", index === active && "is-active")}
              onMouseDown={event => { event.preventDefault(); choose(match); }} onMouseEnter={() => setActive(index)}>
              <Icon name="user" size={18} />
              <span className="email-lookup__text">
                <span className="email-lookup__name">{match.name || match.email}</span>
                {match.name && <span className="email-lookup__email">{match.email}</span>}
                {fillHint && <small className="email-lookup__hint">{fillHint}</small>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
