"use client";
import { useEffect, useState } from "react";
import { Alert, Button, FormField, Input, Modal, ModalFooter, SelectionDropdown } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { PARTNER_NAME_MAX, PLAYER_PARTNERS_MAX, partnerOptions } from "@/lib/partners";
import type { Partner, PartnerRef } from "@/lib/partners";

type Loaded = { partners: PartnerRef[]; all: Partner[] };

/**
 * Issue #140: the Edit partners dialog, opened from a Players table cell and from Player Detail (admins only). It reads the player's partners and every partner
 * from D1, offers the active ones (and the archived ones the player already has) in the design system multi-select, can add a new partner inline, and saves the
 * whole list. D1 only: nothing goes to GHL. An error shows under Save and the dialog stays open; `onSaved` gets the saved list.
 */
export function PlayerPartnersEditor({ contactId, playerName, onClose, onSaved }: { contactId: string; playerName: string; onClose: () => void; onSaved: (partners: PartnerRef[]) => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null), [selected, setSelected] = useState<string[]>([]), [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [newName, setNewName] = useState(""), [addError, setAddError] = useState(""), [adding, setAdding] = useState(false);
  const url = `/api/players/${encodeURIComponent(contactId)}/partners`;

  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error(await failureMessage(response, "The partners could not be loaded.")); return response.json() as Promise<Loaded>; })
      .then(data => { setLoaded(data); setSelected(data.partners.map(partner => partner.id)); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setLoadError(failure instanceof Error ? failure.message : "The partners could not be loaded."); });
    return () => controller.abort();
  }, [url]);

  async function addPartner() {
    if (!loaded || adding) return;
    const name = newName.trim();
    if (!name) { setAddError("Enter the partner's name."); return; }
    setAdding(true); setAddError("");
    try {
      const response = await fetch("/api/partners", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
      if (!response.ok) { setAddError(await failureMessage(response, "The partner could not be added. Try again.")); return; }
      const { partner } = await response.json() as { partner: Partner };
      setLoaded({ ...loaded, all: [...loaded.all, partner] });
      if (selected.length < PLAYER_PARTNERS_MAX) setSelected([...selected, partner.id]);
      setNewName("");
    } catch { setAddError("We could not reach the server. Try again."); }
    finally { setAdding(false); }
  }

  async function save() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ partnerIds: selected }) });
      if (!response.ok) { setError(await failureMessage(response, "The partners could not be saved. Try again.")); return; }
      onSaved((await response.json() as { partners: PartnerRef[] }).partners);
    } catch { setError("We could not reach the server. Try again."); }
    finally { setBusy(false); }
  }

  const current = loaded?.partners.map(partner => partner.id) ?? [];
  return (
    <Modal open onClose={onClose} title="Edit partners" description={`Partners assigned to ${playerName}.`}>
      <div className="fxp-stack">
        {loadError && <Alert tone="error">{loadError}</Alert>}
        {!loaded && !loadError && <p className="muted" role="status">Loading partners…</p>}
        {loaded && <>
          <SelectionDropdown label="Partners" multiple maxSelections={PLAYER_PARTNERS_MAX} searchable options={partnerOptions(loaded.all, current)} value={selected}
            onChange={value => setSelected(value as string[])} placeholder="Select partners" help={`Choose up to ${PLAYER_PARTNERS_MAX} partners. Archived partners cannot be added.`} />
          <FormField label="Add a partner" error={addError} help="Adds the partner to the list and selects it.">
            <Input name="newPartner" maxLength={PARTNER_NAME_MAX} value={newName} onChange={event => setNewName(event.target.value)}
              onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void addPartner(); } }} />
          </FormField>
          <div><Button variant="secondary" size="small" icon="plus" disabled={adding} onClick={() => void addPartner()}>{adding ? "Adding…" : "Add partner"}</Button></div>
        </>}
        <ModalFooter>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={!loaded || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</Button>
        </ModalFooter>
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </Modal>
  );
}
