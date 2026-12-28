"use client";
import { useState } from "react";
import { ConfirmModal, Dropdown, FormField } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { RANGE_ORDER_PROBLEM, levelOptions, levelRange, rangeLabel } from "@/lib/levels";
import type { LevelRange } from "@/lib/levels";
import { rangeEnds, rangeValue } from "@/lib/player-edit";

/** Issue #844: the problem shown under To while From is above it; "" otherwise (a missing end only keeps Save off). */
export function rangePickProblem(value: string): string {
  const { from, to } = rangeEnds(value);
  if (!from || !to) return "";
  return levelRange(from, to) ? "" : RANGE_ORDER_PROBLEM;
}

/**
 * Issue #844 decision 10: the level as two dropdowns, From and To, with the same list (#815: the seven tiers; a saved College or academy shows, disabled). `value` is the
 * level field's value ("From to To", or one name for both), so a single level shows in both. No empty option: a level is changed, never cleared. Two form fields, which the caller
 * lays out (a row, or two cells of the Edit player grid); `label` names the level in the From label, `help` goes under From and `className` on both.
 */
export function LevelRangeFields({ value, onChange, disabled, error, label, help, className }: {
  value: string; onChange: (value: string) => void; disabled?: boolean; error?: string; label?: string; help?: string; className?: string;
}) {
  const { from, to } = rangeEnds(value);
  return (
    <>
      <FormField label={label ? `${label}: From` : "From"} help={help} className={className}>
        <Dropdown options={levelOptions(from)} value={from ?? ""} placeholder="Choose a level" disabled={disabled} onChange={next => onChange(rangeValue(next, to ?? ""))} />
      </FormField>
      <FormField label="To" error={error || rangePickProblem(value)} className={className}>
        <Dropdown options={levelOptions(to)} value={to ?? ""} placeholder="Choose a level" disabled={disabled} onChange={next => onChange(rangeValue(from ?? next, next))} />
      </FormField>
    </>
  );
}

/** The two ends of a pick as a range, null until both are picked in order. */
export const pickedRange = (value: string): LevelRange | null => { const { from, to } = rangeEnds(value); return levelRange(from, to); };

/** Saves a range with PUT /api/players/<id>/level (GHL takes the upper end first, then the portal the range). Answers the error to show, "" when saved. */
export async function saveLevelRange(contactId: string, range: LevelRange): Promise<string> {
  try {
    const response = await fetch(`/api/players/${encodeURIComponent(contactId)}/level`, {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: range.from, to: range.to }),
    });
    return response.ok ? "" : await failureMessage(response, "The level could not be saved. Try again.");
  } catch { return "We could not reach the server. Try again."; }
}

/**
 * Issue #635: Set level… from a Players row's Actions menu (table and cards). Issue #844: From and To, opened with the row's range (a single level in both); with none, nothing
 * is picked and Save waits for both. Save stays off while From is above To. The caller shows the new range in the row.
 */
export function LevelPicker({ contactId, playerName, current, onClose, onSaved }: {
  contactId: string; playerName: string; current: LevelRange | null; onClose: () => void; onSaved: (range: LevelRange) => void;
}) {
  const saved = current ? rangeValue(current.from, current.to) : "";
  const [value, setValue] = useState(saved), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const range = pickedRange(value);
  async function save() {
    if (!range) return;
    setBusy(true); setError("");
    const failure = await saveLevelRange(contactId, range);
    setBusy(false);
    if (failure) setError(failure); else onSaved(range);
  }
  return (
    <ConfirmModal open title="Set level" description={`Which level does ${playerName} play at? Pick the same level in both for one level. Opportunity matching uses the To level, before the level on their plan.`}
      confirmLabel="Save level" busy={busy} confirmDisabled={!range || (!!current && rangeLabel(range) === rangeLabel(current))} error={error} onConfirm={() => void save()} onClose={onClose}>
      <div className="ds-edit-group__fields"><LevelRangeFields value={value} onChange={next => { setError(""); setValue(next); }} disabled={busy} /></div>
    </ConfirmModal>
  );
}
