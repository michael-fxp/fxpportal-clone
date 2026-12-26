"use client";
import { Alert, FormGroup, SummaryGrid } from "@fxp/design-system";
import type { LeadApplicationRow, LeadApplicationSection } from "@/lib/lead-application";

/** Issue #792: the picked lead's own answers in the form, from the pick until another pick, "Not this lead" or Clear form. `failed` when GHL could not be read. */
export type LeadContext = { state: "loading" } | { state: "failed" } | { state: "ready"; sections: readonly LeadApplicationSection[] };

/** An answer longer than this takes the whole row. */
const WIDE_FROM = 60;
const answer = ({ text, href }: LeadApplicationRow) => (href ? <a className="link" href={href} target="_blank" rel="noopener noreferrer">{text}</a> : text);

/** Issue #792: the "From their application" tab: read only, only the answers the lead gave. */
export function LeadApplicationPanel({ context }: { context: LeadContext }) {
  if (context.state === "loading") return <p className="field-help" role="status">Loading their application…</p>;
  if (context.state === "failed") return <Alert tone="warning" title="Their application could not be loaded">You can still fill in the form and save it.</Alert>;
  if (!context.sections.length) return <p className="field-help">GHL has no answers from this lead.</p>;
  return context.sections.map(section => (
    <FormGroup key={section.title} title={section.title}>
      <SummaryGrid aria-label={section.title} items={section.rows.map(row => ({ key: row.label, label: row.label, value: answer(row), wide: row.text.length > WIDE_FROM }))} />
    </FormGroup>
  ));
}
