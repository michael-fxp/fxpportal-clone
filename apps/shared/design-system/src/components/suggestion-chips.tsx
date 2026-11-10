"use client";
import { cx } from "./utils";

export type Suggestion = { /** Short chip text. */ label: string; /** What the chip puts in the field. */ text: string };

/** The field's next value after a chip: the chip's text replaces an empty field or one still holding another chip's text; anything typed is kept and the text goes on a new line. */
export function applySuggestion(current: string, text: string, suggestions: readonly Suggestion[]) {
  const value = current.trim();
  return !value || suggestions.some(item => item.text === value) ? text : `${current.replace(/\s+$/, "")}\n${text}`;
}

/** A row of quick answers as small pill buttons, for example common reasons under a note field. Clicking one calls `onPick` with its full text; the field it fills stays editable. */
export function SuggestionChips({ label, suggestions, onPick, disabled = false, className }: { label: string; suggestions: readonly Suggestion[]; onPick: (text: string) => void; disabled?: boolean; className?: string }) {
  if (!suggestions.length) return null;
  return (
    <div className={cx("ds-chips", className)} role="group" aria-label={label}>
      {suggestions.map(item => <button type="button" key={item.label} className="ds-chip" title={item.text} disabled={disabled} onClick={() => onPick(item.text)}>{item.label}</button>)}
    </div>
  );
}
