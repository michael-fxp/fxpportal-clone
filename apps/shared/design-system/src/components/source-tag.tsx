import type { ReactNode } from "react";

// Issue #660: its own module, so a form field (./field.tsx) does not load the Issues chip's Radix Popover (./tone-chip.tsx).
/**
 * Issue #334 (R2 §2.1): the small tag beside a field label that says where its value came from ("from application": filled from the lead's GHL answers). The field stays
 * editable; the caller drops the tag once the value changes. Text, never colour alone.
 */
export function SourceTag({ children = "from application" }: { children?: ReactNode }) {
  return <span className="ds-tone-chip ds-tone-chip--info ds-source-tag">{children}</span>;
}
