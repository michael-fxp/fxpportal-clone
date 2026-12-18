"use client";
import { useEffect, useState } from "react";
import { Alert, Button, Modal, ModalFooter, Skeleton } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import type { EditForm, EditTab } from "@/lib/player-edit";
import type { GuardianDetails } from "@/lib/guardian";
import { PlayerEditModal } from "./player-edit-modal";

type Loaded = { name: string; edit: EditForm; guardian: GuardianDetails | null };

/**
 * Issue #659: the Edit player modal opened from the Players table, where the page's own data is not at hand. It reads the form from GET /api/players/<id>/edit (the same read as the
 * page, so the two forms cannot differ), shows a small loading dialog while it comes, and then is the modal itself. A failed read shows the reason with Close. `onSaved` gets the
 * labels of the saved fields; the caller closes it and refreshes the row.
 */
export function PlayerEditLoader({ contactId, playerName, initialTab, onClose, onSaved, onPartlySaved }: { contactId: string; playerName: string; initialTab?: EditTab; onClose: () => void; onSaved: (fields: string[]) => void; onPartlySaved?: () => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null), [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/players/${encodeURIComponent(contactId)}/edit`, { signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error(await failureMessage(response, "The form could not be loaded. Try again.")); return response.json() as Promise<Loaded>; })
      .then(setLoaded)
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "The form could not be loaded. Try again."); });
    return () => controller.abort();
  }, [contactId]);
  if (loaded) return <PlayerEditModal playerName={loaded.name} contactId={contactId} form={loaded.edit} guardian={loaded.guardian} initialTab={initialTab} onClose={onClose} onSaved={onSaved} onPartlySaved={onPartlySaved} />;
  return (
    <Modal open onClose={onClose} title="Edit player" eyebrow={<span>{playerName}</span>}>
      {error ? <Alert tone="error">{error}</Alert> : <Skeleton height={240} label="Loading the player" />}
      <ModalFooter><Button type="button" variant="secondary" onClick={onClose}>{error ? "Close" : "Cancel"}</Button></ModalFooter>
    </Modal>
  );
}
