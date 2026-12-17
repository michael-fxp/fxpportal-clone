"use client";
import { useState } from "react";
import { FormField, UnitInput } from "@fxp/design-system";
import { BODY_MEASURES, entryOf, measureRange, valueOfEntry } from "@/lib/body-measures";
import type { BodyMeasure, MeasureEntry, MeasureUnit } from "@/lib/body-measures";

/** The boxes of each unit: what names them, the unit after them and a placeholder. Feet and inches are two boxes. */
const PARTS: Record<MeasureUnit, readonly { label: string; suffix: string; placeholder: string }[]> = {
  cm: [{ label: "centimetres", suffix: "cm", placeholder: "182" }],
  ftin: [{ label: "feet", suffix: "ft", placeholder: "6" }, { label: "inches", suffix: "in", placeholder: "0" }],
  kg: [{ label: "kilograms", suffix: "kg", placeholder: "76" }],
  lbs: [{ label: "pounds", suffix: "lbs", placeholder: "168" }],
};

/**
 * Issue #622: the CV form's Height or Weight. The player types a number in cm or ft / in (kg or lbs); the answer is stored as `"<cm> cm"` or `"<kg> kg"` (`valueOfEntry`), so a
 * draft saves whatever is typed and Send to team checks the range. A stored answer that cannot be read ("tall") leaves the boxes blank and shows as a note until a number is typed.
 * The unit is a display choice: switching it converts the number shown, and the stored answer changes only when the player edits it.
 */
export function BodyMeasureField({ measure, name, value, onChange, error, disabled, source }: {
  measure: BodyMeasure; name: string; value: string; onChange: (value: string) => void; error?: string; disabled?: boolean; source?: string;
}) {
  const { label, units } = BODY_MEASURES[measure];
  const [entry, setEntry] = useState<MeasureEntry>(() => entryOf(measure, value, units[0].value)), [seen, setSeen] = useState(value);
  // The answer changed from outside (a CV import, "Clear the filled details", a reload): show it, in the unit already chosen.
  if (value !== seen) { setSeen(value); setEntry(entryOf(measure, value, entry.unit)); }
  const edit = (next: MeasureEntry) => { const stored = valueOfEntry(next); setEntry(next); setSeen(stored); onChange(stored); };
  const unreadable = value.trim() !== "" && entryOf(measure, value, entry.unit).main === "";
  const values = entry.unit === "ftin" ? [entry.main, entry.inches] : [entry.main];
  const word = label.toLowerCase();
  return (
    <FormField label={label} required error={error} source={source}
      help={unreadable ? `Previously saved as "${value.trim()}". Enter your ${word} as a number, ${measureRange(measure)}.` : `${measureRange(measure)}.`}>
      <UnitInput label={label} disabled={disabled} units={units} unit={entry.unit}
        onUnitChange={unit => setEntry(entryOf(measure, value, unit as MeasureUnit))}
        parts={PARTS[entry.unit].map((part, index) => ({
          ...part, name: index === 0 ? name : `${name}.inches`, value: values[index],
          onChange: text => edit(index === 0 ? { ...entry, main: text } : { ...entry, inches: text }),
        }))} />
    </FormField>
  );
}
