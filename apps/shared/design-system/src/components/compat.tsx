"use client";
import { Dropdown } from "./dropdown";
import type { Option } from "./internal";
import { SelectionDropdown } from "./selection-dropdown";

/** Compatibility wrapper for the earlier MultiSelect: a checkbox dropdown with chips. */
export function MultiSelect({ options, value = [], onChange, label = "Select options", limit = options.length }: { options: readonly Option[]; value?: string[]; onChange?: (value: string[]) => void; label?: string; limit?: number }) {
  return <SelectionDropdown multiple label={label} options={options} value={value} maxSelections={limit} onChange={next => onChange?.(next as string[])} />;
}

/** Compatibility wrapper for the earlier SearchableSelect. The list now supports type-to-select instead of a separate search box. */
export function SearchableSelect({ options, value, onChange, label = "Search options", placeholder = "Choose an option" }: { options: readonly Option[]; value?: string; onChange?: (value: string) => void; label?: string; placeholder?: string; multiple?: boolean }) {
  return <Dropdown options={options} value={value ?? ""} onChange={onChange} placeholder={placeholder} aria-label={label} />;
}
