"use client";
import { useState } from "react";
import { FormField, UnitInput } from "@fxp/design-system";
import { BODY_MEASURES, entryOf, entryProblem, measureRange, settledEntry, valueOfEntry } from "@/lib/body-measures";
import type { BodyMeasure, MeasureEntry, MeasureUnit } from "@/lib/body-measures";

/** The boxes of each unit: what names them, the unit after them and a placeholder. Feet and inches are two boxes. */
const PARTS: Record<MeasureUnit, readonly { label: string; suffix: string; placeholder: string }[]> = {
  cm: [{ label: "centimetres", suffix: "cm", placeholder: "182" }],
  ftin: [{ label: "feet", suffix: "ft", placeholder: "6" }, { label: "inches", suffix: "in", placeholder: "0" }],
  kg: [{ label: "kilograms", suffix: "kg", placeholder: "76" }],
  lbs: [{ label: "pounds", suffix: "lbs", placeholder: "168" }],
};
/** What the help line says the box also understands (no-break spaces, so a value stays on one line). Not in ft / in: its number pad has no feet mark. */
const ALSO: Partial<Record<MeasureUnit, string>> = { cm: ` You can also type 5'11".`, kg: " You can also type 170\u00a0lbs or 11\u00a0st\u00a04.", lbs: " You can also type 11\u00a0st\u00a04." };

/**
 * Issue #622: the CV form's Height or Weight. The player types a number in cm or ft / in (kg or lbs); the answer is stored as `"<cm> cm"` or `"<kg> kg"` (`valueOfEntry`), so a
 * draft saves whatever is typed and Send to team checks the range. A stored answer that cannot be read ("tall") leaves the boxes blank and shows as a note until a number is typed.
 * A value typed with its own unit (5'11", 170 lbs, 11 st 4) is converted as it is typed, and the box shows the chosen unit once the player leaves it. One that cannot be read or is
 * out of range stays as typed, with the reason under it (issue #818).
 * The unit is a display choice: switching it converts the number shown and the range in the help line (issue #833), and the stored answer changes only when the player edits it.
 */
export function BodyMeasureField({ measure, name, value, onChange, error, disabled, source }: {
  measure: BodyMeasure; name: string; value: string; onChange: (value: string) => void; error?: string; disabled?: boolean; source?: string;
}) {
  const { label, units } = BODY_MEASURES[measure];
  const [entry, setEntry] = useState<MeasureEntry>(() => entryOf(measure, value, units[0].value)), [seen, setSeen] = useState(value), [left, setLeft] = useState(false);
  // The answer changed from outside (a CV import, "Clear the filled details", a reload): show it, in the unit already chosen.
  if (value !== seen) { setSeen(value); setEntry(entryOf(measure, value, entry.unit)); setLeft(false); }
  const edit = (next: MeasureEntry) => { const stored = valueOfEntry(next); setEntry(next); setLeft(false); setSeen(stored); onChange(stored); };
  const problem = left ? entryProblem(entry) : "";
  const unreadable = value.trim() !== "" && entry.main === "" && entry.inches === "";
  const values = entry.unit === "ftin" ? [entry.main, entry.inches] : [entry.main];
  const word = label.toLowerCase();
  return (
    <FormField label={label} required error={problem || error} source={source}
      help={unreadable ? `Previously saved as "${value.trim()}". Enter your ${word} as a number, ${measureRange(measure, entry.unit)}.` : `${measureRange(measure, entry.unit)}.${ALSO[entry.unit] ?? ""}`}>
      <UnitInput label={label} disabled={disabled} units={units} unit={entry.unit}
        onUnitChange={unit => { setEntry(entryOf(measure, value, unit as MeasureUnit)); setLeft(false); }}
        onLeave={() => { setEntry(settledEntry(entry)); setLeft(true); }}
        parts={PARTS[entry.unit].map((part, index) => ({
          ...part, name: index === 0 ? name : `${name}.inches`, value: values[index],
          onChange: text => edit(index === 0 ? { ...entry, main: text } : { ...entry, inches: text }),
        }))} />
    </FormField>
  );
}
