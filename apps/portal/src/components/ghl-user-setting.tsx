"use client";
import { useEffect, useState } from "react";
import { Alert, Button, FormField, Select } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { isHighlightEditor } from "@/lib/permissions";

type Editor = { id: string; role: string; hubs: readonly string[]; ghlUserId: string | null };
type Choices = { users: { id: string; name: string; email: string; takenBy: string | null }[]; suggestedId: string | null };

/** Issue #724: the GHL user of a Highlight Editor, who becomes Owner of the player's contact on a video assignment. Nothing shows for anyone else. */
export function GhlUserSetting<T extends Editor>({ user, onSaved }: { user: T; onSaved: (user: T) => void }) {
  return isHighlightEditor(user) ? <GhlUserField key={user.id} user={user} onSaved={onSaved} /> : null;
}

function GhlUserField<T extends Editor>({ user, onSaved }: { user: T; onSaved: (user: T) => void }) {
  const [choices, setChoices] = useState<Choices>(), [failed, setFailed] = useState(false), [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string>(), [notice, setNotice] = useState<{ tone: "info" | "error"; text: string }>();
  useEffect(() => {
    let live = true;
    void fetch(`/api/users/${user.id}/ghl-users`).then(async response => {
      if (!response.ok) throw new Error();
      const body = await response.json() as Choices;
      if (live) setChoices(body);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [user.id]);

  const saved = user.ghlUserId ?? "", selected = picked ?? (saved || choices?.suggestedId || "");
  async function save(ghlUserId: string | null) {
    setBusy(true); setNotice(undefined);
    const response = await fetch(`/api/users/${user.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ghlUserId }) });
    if (response.ok) {
      onSaved(await response.json() as T);
      // After a Clear the email match is not picked again until the page is opened again.
      setPicked(ghlUserId === null ? "" : undefined);
      setNotice({ tone: "info", text: ghlUserId ? "GHL user saved." : "GHL user cleared." });
    } else setNotice({ tone: "error", text: await failureMessage(response, "Could not save the GHL user.") });
    setBusy(false);
  }

  return (
    <div className="fxp-stack">
      <FormField label="GHL user" help="Becomes Owner of the player’s GHL contact when this editor is assigned a video.">
        <Select value={selected} disabled={busy || !choices} onChange={event => { setPicked(event.target.value); setNotice(undefined); }}>
          <option value="">No GHL user</option>
          {/* The saved value stays selected while the list loads, when it cannot be loaded, and when GHL no longer has the user. */}
          {saved && !choices?.users.some(entry => entry.id === saved) && <option value={saved}>{choices ? "Saved GHL user (no longer in GHL)" : "Saved GHL user (name not loaded)"}</option>}
          {choices?.users.map(entry => <option key={entry.id} value={entry.id}>{entry.name ? `${entry.name} (${entry.email})` : entry.email}{entry.takenBy ? `, linked to ${entry.takenBy}` : ""}</option>)}
        </Select>
      </FormField>
      {!choices && !failed && <p className="muted">Loading GHL users</p>}
      {!saved && selected && <p className="muted">Not saved yet</p>}
      <div className="actions">
        <Button type="button" disabled={busy || !choices || selected === saved} onClick={() => void save(selected || null)}>Save GHL user</Button>
        <Button type="button" variant="secondary" disabled={busy || !saved} onClick={() => void save(null)}>Clear GHL user</Button>
      </div>
      {failed && <Alert tone="error">GHL users could not be loaded</Alert>}
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
    </div>
  );
}
