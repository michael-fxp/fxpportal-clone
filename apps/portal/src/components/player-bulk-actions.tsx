"use client";
import { useState } from "react";
import { Alert, Button, useToast } from "@fxp/design-system";
import { ClipboardRefused, copyFetched } from "@/lib/clipboard";
import { failureMessage } from "@/lib/http";
import type { ExportBody } from "@/lib/player-export";

/**
 * Export and Copy on the Players page (issue #153, plan 0115 PR C). Each button keeps its own notice, shown below it (alerts below the triggering button):
 * the ids left out of an explicit selection, or the failure.
 */
type Note = { tone: "warning" | "error"; text: string } | null;
const leftOut = (skipped: number) => `${skipped} selected ${skipped === 1 ? "player no longer matches and was" : "players no longer match and were"} left out.`;
const post = (url: string, body: ExportBody) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Downloads the CSV of `body()` (the filtered set, or the selected ids). */
export function ExportButton({ label, body, className, variant = "secondary" }: { label: string; body: () => ExportBody; className?: string; variant?: "secondary" | "clear" }) {
  const [busy, setBusy] = useState(false), [note, setNote] = useState<Note>(null);
  async function run() {
    if (busy) return;
    setBusy(true); setNote(null);
    try {
      const response = await post("/api/players/export", body());
      if (!response.ok) throw new Error(await failureMessage(response, "The export could not be made. Try again."));
      const skipped = Number(response.headers.get("x-skipped-count") ?? 0);
      const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "players.csv";
      const url = URL.createObjectURL(await response.blob()), link = document.createElement("a");
      link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      if (skipped > 0) setNote({ tone: "warning", text: leftOut(skipped) });
    } catch (failure) {
      setNote({ tone: "error", text: failure instanceof Error ? failure.message : "The export could not be made. Try again." });
    } finally { setBusy(false); }
  }
  return (
    <span className={["players-action", className].filter(Boolean).join(" ")}>
      <Button type="button" variant={variant} size="small" icon="file-csv" loading={busy} onClick={() => void run()}>{label}</Button>
      {note && <span className="players-action__note"><Alert tone={note.tone}>{note.text}</Alert></span>}
    </span>
  );
}

/**
 * Copies one profile block per player to the clipboard from one click, Safari included: the fetch starts inside the click and its promise goes straight to the clipboard
 * (`copyFetched`). Confirms with a toast; a failure shows "Could not copy" (or the server's message) below the button.
 */
export function CopyButton({ label, body }: { label: string; body: () => ExportBody }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false), [note, setNote] = useState<Note>(null);
  function run() {
    if (busy) return;
    setBusy(true); setNote(null);
    let result = { count: 0, skipped: 0 };
    const text = post("/api/players/copy", body()).then(async response => {
      if (!response.ok) throw new Error(await failureMessage(response, "The players could not be copied. Try again."));
      const answer = await response.json() as { text: string; count: number; skipped: number };
      result = answer;
      return answer.text;
    });
    copyFetched(text).then(() => {
      toast(`Copied ${result.count} ${result.count === 1 ? "profile" : "profiles"}`);
      if (result.skipped > 0) setNote({ tone: "warning", text: leftOut(result.skipped) });
    }, failure => {
      setNote({ tone: "error", text: failure instanceof ClipboardRefused || !(failure instanceof Error) ? "Could not copy" : failure.message });
    }).finally(() => setBusy(false));
  }
  return (
    <span className="players-action">
      <Button type="button" variant="secondary" size="small" icon="copy" loading={busy} onClick={run}>{label}</Button>
      {note && <span className="players-action__note"><Alert tone={note.tone}>{note.text}</Alert></span>}
    </span>
  );
}
