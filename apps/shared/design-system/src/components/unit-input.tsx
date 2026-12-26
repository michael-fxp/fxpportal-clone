"use client";
import { SegmentedControl } from "./controls";
import { cx } from "./utils";

/** One box of a `UnitInput`: centimetres, or feet and then inches, kilograms or pounds. */
export type UnitInputPart = {
  /** Names the box for screen readers, with the group's label ("Height, feet"). */
  label: string;
  name?: string;
  /** The text as typed. The caller reads it: a box may hold a value with its own unit (5'11", 170 lbs). */
  value: string;
  onChange: (value: string) => void;
  /** The short unit after the box: "cm", "ft", "in", "kg", "lbs". */
  suffix: string;
  placeholder?: string;
};

export type UnitInputProps = {
  id?: string;
  /** The measure's name ("Height"): the group's accessible name, and the start of each box's. */
  label: string;
  /** One box per part: a unit with two (feet and inches) has two. */
  parts: readonly UnitInputPart[];
  /** The units the toggle offers, and the one chosen. The caller converts the boxes when the unit changes. */
  units: readonly { value: string; label: string }[];
  unit: string;
  onUnitChange: (unit: string) => void;
  /** Focus left the boxes (not a move from feet to inches): the moment to tidy what was typed or show its problem. */
  onLeave?: () => void;
  required?: boolean; disabled?: boolean;
  "aria-describedby"?: string; "aria-invalid"?: boolean;
  className?: string;
};

/**
 * A measure entered as a number with a unit toggle: Height in cm or ft / in, Weight in kg or lbs. Put it inside a `FormField` (which passes `id`, the help and error ids and
 * `aria-invalid`). A single box opens the full phone keyboard, so a value with its own unit can be typed; feet and inches open the number pad. The boxes are plain inputs, so the form's own input styling applies. The component holds no state and does no conversion: the caller owns the boxes and the unit.
 */
export function UnitInput({ id, label, parts, units, unit, onUnitChange, onLeave, required, disabled, className, ...aria }: UnitInputProps) {
  return (
    <div className={cx("ds-unit-input", className)} role="group" aria-label={label}>
      <div className="ds-unit-input__parts" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onLeave?.(); }}>
        {parts.map((part, index) => (
          <span className="ds-unit-input__part" key={part.suffix}>
            <input id={index === 0 ? id : undefined} name={part.name} className="ds-unit-input__input" type="text" inputMode={parts.length > 1 ? "decimal" : "text"} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={20}
              value={part.value} placeholder={part.placeholder} required={required && index === 0} disabled={disabled} aria-label={`${label}, ${part.label}`}
              aria-describedby={aria["aria-describedby"]} aria-invalid={aria["aria-invalid"]} onChange={event => part.onChange(event.target.value)} />
            <span className="ds-unit-input__suffix" aria-hidden="true">{part.suffix}</span>
          </span>
        ))}
      </div>
      <SegmentedControl label={`${label} unit`} size="sm" clearable={false} disabled={disabled} options={units} value={unit} onChange={next => { if (next) onUnitChange(next); }} />
    </div>
  );
}
