"use client";
import { cx } from "./utils";

/**
 * A row of quick answers as small pill buttons, for example common reasons under a note field. Clicking one calls `onPick` with its text; the field it fills stays editable.
 * `active` marks the chip whose text is the field's value now (`aria-pressed`).
 */
export function SuggestionChips({ label, suggestions, active, onPick, disabled = false, className }: { label: string; suggestions: readonly string[]; active?: string; onPick: (text: string) => void; disabled?: boolean; className?: string }) {
  if (!suggestions.length) return null;
  return (
    <div className={cx("ds-chips", className)} role="group" aria-label={label}>
      {suggestions.map(text => <button type="button" key={text} className="ds-chip" aria-pressed={active === text} disabled={disabled} onClick={() => onPick(text)}>{text}</button>)}
    </div>
  );
}
