"use client";
import { Alert } from "./feedback";
import type { Option } from "./internal";
import { SelectionDropdown } from "./selection-dropdown";

export type ListPickerProps = {
  label: string; options: readonly Option[]; value: readonly string[]; onChange: (value: string[]) => void;
  /** The most choices (3 positions by default). */
  max?: number;
  /** A soft rule's message (for example positions from clashing families). Shown under the field; it never blocks. */
  warning?: string; warningTitle?: string;
  /** Older answers that are not on the list, as they were typed. Shown under the field so a person picks the right entry. */
  unrecognised?: readonly string[];
  id?: string; name?: string; required?: boolean; help?: string; placeholder?: string; error?: string; disabled?: boolean;
  /** A search box in the menu, for long lists. */
  searchable?: boolean;
  className?: string;
};

/**
 * Issue #277: a multiple choice from a fixed list, with removable chips, and its notes underneath: the answers that were not on the list ("Unrecognised: pick from the list")
 * and a soft warning. Nothing outside the list can be chosen.
 */
export function ListPicker({ label, options, value, onChange, max = 3, warning = "", warningTitle = "Check this", unrecognised = [], id, name, required, help, placeholder, error, disabled, searchable, className }: ListPickerProps) {
  return (
    <div className={className ? `ds-list-picker ${className}` : "ds-list-picker"}>
      <SelectionDropdown multiple label={label} options={options} value={[...value]} maxSelections={max} onChange={next => onChange(next as string[])} id={id} name={name}
        required={required} help={help} placeholder={placeholder} error={error} disabled={disabled} searchable={searchable} />
      {unrecognised.length > 0 && (
        <Alert tone="warning" title="Unrecognised: pick from the list">Not on the list: {unrecognised.join(", ")}.</Alert>
      )}
      {warning && <Alert tone="warning" title={warningTitle}>{warning}</Alert>}
    </div>
  );
}

/** The position picker: up to 3 positions under their family headings (the options carry `group`). */
export function PositionPicker({ label = "Positions", placeholder = "Choose up to 3 positions", warningTitle = "Check these positions", ...props }: Omit<ListPickerProps, "label"> & { label?: string }) {
  return <ListPicker label={label} placeholder={placeholder} warningTitle={warningTitle} {...props} />;
}

/** The country picker (passports): a searchable list of countries, several allowed. */
export function CountryPicker({ label = "Passports", placeholder = "Choose the countries", max = 5, ...props }: Omit<ListPickerProps, "label" | "searchable"> & { label?: string }) {
  return <ListPicker label={label} placeholder={placeholder} max={max} searchable {...props} />;
}
