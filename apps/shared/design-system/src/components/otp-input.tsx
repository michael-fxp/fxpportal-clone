"use client";
import { useRef } from "react";
import type { ClipboardEvent, KeyboardEvent } from "react";
import { cx } from "./utils";

/**
 * A one-time code in single-digit boxes (issue #478, `/launch`; #271 reuses it). The value is the digits typed so far, left to right with no gaps. Typing or pasting fills from the
 * focused box (a paste of the whole code fills every box, wherever it lands); Backspace clears the box, or the one before when it is empty; the arrow keys move. The first box carries
 * `autocomplete="one-time-code"`, so a phone can offer the code from the email or SMS; every box has `inputMode="numeric"` for the number pad. `onComplete` runs when the last digit is in.
 */
export type OtpStep = { value: string; focus: number };
const digitsOf = (text: string) => text.replace(/\D/g, "");

/** What typing or pasting `typed` into box `index` does. Pure (tested). */
export function otpInsert(value: string, index: number, typed: string, length = 6): OtpStep {
  const digits = digitsOf(typed);
  if (!digits) return { value, focus: Math.min(index, value.length, length - 1) };
  if (digits.length >= length) return { value: digits.slice(0, length), focus: length - 1 };
  const at = Math.min(index, value.length), next = (value.slice(0, at) + digits + value.slice(at + digits.length)).slice(0, length);
  return { value: next, focus: Math.min(at + digits.length, length - 1) };
}

/** What Backspace in box `index` does: a filled box is cleared and keeps the focus; an empty one clears the box before it and moves there. Pure (tested). */
export function otpBackspace(value: string, index: number): OtpStep {
  if (index < value.length) return { value: value.slice(0, index) + value.slice(index + 1), focus: index };
  if (index === 0 || !value.length) return { value, focus: 0 };
  return { value: value.slice(0, value.length - 1), focus: value.length - 1 };
}

/** What a box's change event does: `raw` is the box's new text (one typed digit, the old digit next to a new one, an autofilled code, or empty after a delete). Pure (tested). */
export function otpChange(value: string, index: number, raw: string, length = 6): OtpStep {
  if (!raw) return otpBackspace(value, index);
  const old = value[index] ?? "", typed = old && raw.length === 2 && raw.includes(old) ? raw.replace(old, "") : raw;
  return otpInsert(value, index, typed, length);
}

export function OtpInput({ value, onChange, onComplete, length = 6, label = "Code", idPrefix = "otp", disabled = false, invalid = false, autoFocus = false, describedBy }: {
  value: string; onChange: (value: string) => void; /** The full code, once the last digit is in. */ onComplete?: (value: string) => void; length?: number;
  /** The group's name for screen readers, also shown above the boxes. */ label?: string; idPrefix?: string; disabled?: boolean; invalid?: boolean; autoFocus?: boolean; describedBy?: string;
}) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const focusBox = (index: number) => { const box = boxes.current[Math.max(0, Math.min(index, length - 1))]; box?.focus(); box?.select(); };
  const apply = (step: OtpStep) => {
    if (step.value !== value) onChange(step.value);
    requestAnimationFrame(() => focusBox(step.focus));
    if (step.value.length === length && step.value !== value) onComplete?.(step.value);
  };
  const onKeyDown = (index: number) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") { event.preventDefault(); apply(otpBackspace(value, index)); }
    else if (event.key === "ArrowLeft" && index > 0) { event.preventDefault(); focusBox(index - 1); }
    else if (event.key === "ArrowRight" && index < Math.min(value.length, length - 1)) { event.preventDefault(); focusBox(index + 1); }
  };
  const onPaste = (index: number) => (event: ClipboardEvent<HTMLInputElement>) => { event.preventDefault(); apply(otpInsert(value, index, event.clipboardData.getData("text"), length)); };
  return (
    <fieldset className={cx("ds-otp", invalid && "ds-otp--invalid")} disabled={disabled} aria-describedby={describedBy}>
      <legend className="ds-otp__label">{label}</legend>
      <div className="ds-otp__boxes">
        {Array.from({ length }, (_, index) => (
          <input key={index} ref={element => { boxes.current[index] = element; }} id={`${idPrefix}-${index + 1}`} className="ds-otp__box" type="text" inputMode="numeric" pattern="[0-9]*"
            autoComplete={index === 0 ? "one-time-code" : "off"} aria-label={`Digit ${index + 1} of ${length}`} aria-invalid={invalid || undefined} value={value[index] ?? ""}
            // Only the next empty box (or the last) takes the focus, so the digits stay in order.
            onFocus={event => { if (index > value.length) focusBox(value.length); else event.currentTarget.select(); }}
            onChange={event => apply(otpChange(value, index, event.currentTarget.value, length))}
            onKeyDown={onKeyDown(index)} onPaste={onPaste(index)} autoFocus={autoFocus && index === 0} />
        ))}
      </div>
    </fieldset>
  );
}
