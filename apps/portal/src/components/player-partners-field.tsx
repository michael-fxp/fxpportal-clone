"use client";
import { useEffect, useState } from "react";
import { Alert, Button, FormField, Input, SelectionDropdown } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { PARTNER_NAME_MAX, PLAYER_PARTNERS_MAX, partnerOptions } from "@/lib/partners";
import type { Partner } from "@/lib/partners";
import { toList } from "@/lib/players";

/**
 * Issue #659 (was the Edit partners dialog of issue #140): the Partners field of Edit player, on its Opportunities tab. It reads every partner from D1 when the tab opens, offers the
 * active ones (and the archived ones the player already has) in the design system multi-select, and can add a new partner inline. The value is the comma separated partner ids;
 * `onChange` gets it, `onNames` the id and name of every partner (for the pending changes list). Saving is the modal's: PUT /api/players/<id>/partners, D1 only, never GHL.
 */
export function PartnersField({ contactId, value, error, busy, onChange, onNames, current }: {
  contactId: string; value: string; error: string; busy: boolean; onChange: (value: string) => void; onNames: (names: Record<string, string>) => void; current: readonly string[];
}) {
  const [all, setAll] = useState<Partner[] | null>(null), [loadError, setLoadError] = useState(""), [newName, setNewName] = useState(""), [addError, setAddError] = useState(""), [adding, setAdding] = useState(false);
  const selected = toList(value);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/players/${encodeURIComponent(contactId)}/partners`, { signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error(await failureMessage(response, "The partners could not be loaded.")); return response.json() as Promise<{ all: Partner[] }>; })
      .then(data => { setAll(data.all); onNames(Object.fromEntries(data.all.map(partner => [partner.id, partner.name]))); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setLoadError(failure instanceof Error ? failure.message : "The partners could not be loaded."); });
    return () => controller.abort();
    // `onNames` is a state setter of the modal; the list is read once per open.
  }, [contactId]);

  async function addPartner() {
    if (!all || adding) return;
    const name = newName.trim();
    if (!name) { setAddError("Enter the partner's name."); return; }
    setAdding(true); setAddError("");
    try {
      const response = await fetch("/api/partners", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
      if (!response.ok) { setAddError(await failureMessage(response, "The partner could not be added. Try again.")); return; }
      const { partner } = await response.json() as { partner: Partner };
      setAll([...all, partner]); onNames({ [partner.id]: partner.name });
      if (selected.length < PLAYER_PARTNERS_MAX) onChange([...selected, partner.id].join(","));
      setNewName("");
    } catch { setAddError("We could not reach the server. Try again."); }
    finally { setAdding(false); }
  }

  if (loadError) return <Alert tone="error">{loadError}</Alert>;
  if (!all) return <p className="muted" role="status">Loading partners…</p>;
  return (
    <div className="fxp-stack">
      <SelectionDropdown label="Partners" multiple maxSelections={PLAYER_PARTNERS_MAX} searchable options={partnerOptions(all, current)} value={selected}
        onChange={next => onChange((next as string[]).join(","))} placeholder="Select partners" help={`Choose up to ${PLAYER_PARTNERS_MAX} partners. Archived partners cannot be added. Partners are saved in the portal only, never in GHL.`} error={error} disabled={busy} />
      <FormField label="Add a partner" error={addError} help="Adds the partner to the list and selects it.">
        <Input name="newPartner" maxLength={PARTNER_NAME_MAX} value={newName} disabled={busy} onChange={event => setNewName(event.target.value)}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void addPartner(); } }} />
      </FormField>
      <div><Button type="button" variant="secondary" size="small" icon="plus" disabled={adding || busy} onClick={() => void addPartner()}>{adding ? "Adding…" : "Add partner"}</Button></div>
    </div>
  );
}
