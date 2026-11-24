"use client";
import { useState } from "react";
import { Alert, Button, Card, FormField, TextareaField, Timeline } from "@fxp/design-system";
import type { TimelineItem } from "@fxp/design-system";
import { longDateTime, playerDateTime } from "@/lib/dates";
import { failureMessage } from "@/lib/http";
import type { ContactLogEntry } from "@/server/contact-log";

const NOTE_MAX = 2000;
const TARGET: Record<"closer" | "support", string> = { closer: "the closer", support: "FXP Support" };

/** One log row as the Timeline shows it, dated "24/11/2026, 05:58" with the long form on hover: a WhatsApp tap names who the player contacted; a staff note shows its author and text. */
export function contactLogItems(entries: readonly ContactLogEntry[]): TimelineItem[] {
  return entries.map(entry => ({
    id: entry.id, date: playerDateTime(entry.at), dateTime: entry.at, dateTitle: longDateTime(entry.at),
    title: entry.kind === "whatsapp_tap" ? `Player opened WhatsApp to ${TARGET[entry.target ?? "support"]}` : `${entry.actorName ?? "Staff"}: ${entry.body ?? ""}`,
    tone: entry.kind === "whatsapp_tap" ? "info" : "neutral",
  }));
}

/**
 * The contact log on /approvals/[id] (issue #181): the player's WhatsApp taps from the contacts card and the staff notes, newest first, with a form to add a note (notes are never edited or deleted).
 * Admins and the closer who onboarded the player see the same entries; the page shows it only to them (`canSeeContactLog`).
 */
export function ContactLog({ id, initial }: { id: string; initial: readonly ContactLogEntry[] }) {
  const [entries, setEntries] = useState(initial), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  async function add() {
    setBusy(true); setMessage(null);
    const response = await fetch(`/api/approvals/${encodeURIComponent(id)}/contact-log`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note }) }).catch(() => null);
    if (response?.ok) { setEntries(((await response.json()) as { entries: ContactLogEntry[] }).entries); setNote(""); setMessage({ tone: "success", text: "Note added." }); }
    else setMessage({ tone: "error", text: response ? await failureMessage(response, "The note could not be saved. Try again.") : "The note could not be saved. Try again." });
    setBusy(false);
  }
  return (
    <Card className="contact-log">
      <h2 className="section-title">Contact log</h2>
      <p className="muted">WhatsApp taps from the player&apos;s contacts card and staff notes. Notes cannot be edited or deleted.</p>
      <Timeline items={contactLogItems(entries)} label="Contact log" empty="No contacts logged yet." />
      <FormField label="Add a note">
        <TextareaField value={note} maxLength={NOTE_MAX} onChange={event => setNote(event.target.value)} />
      </FormField>
      <div className="actions"><Button type="button" disabled={busy || !note.trim()} onClick={() => void add()}>Add note</Button></div>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
    </Card>
  );
}
