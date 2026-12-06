"use client";
import { useState } from "react";
import { Alert, Button, FormField, Input } from "@fxp/design-system";
import { YOUTUBE_ERROR, YOUTUBE_HINT, YOUTUBE_PREFILL_HINT, normalizeYoutubeUrl } from "@/lib/shortlist";
import { failureMessage } from "@/lib/http";

/**
 * Issue #297: the optional YouTube link of the approved highlights video, on the Highlights step. The link is checked here and again by the server
 * (`normalizeYoutubeUrl`); the saved form replaces what was typed. The notice sits under the button.
 * Issue #455 PR 4: with no saved link, `prefill` (the application's Youtube Link, already normalised) fills the box, labelled "from application" until edited; it is saved only
 * when the player presses Save. `invalid`: the application had a link that is not a YouTube video link, so the box stays empty with a note.
 */
export function YoutubeLinkField({ url, prefill = "", invalid = false, onSaved }: { url: string; prefill?: string; invalid?: boolean; onSaved?: () => void }) {
  const start = url || prefill;
  const [value, setValue] = useState(start), [saved, setSaved] = useState(url), [busy, setBusy] = useState(false), [fromGhl, setFromGhl] = useState(!url && !!prefill);
  const [notice, setNotice] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  async function save() {
    if (!normalizeYoutubeUrl(value)) { setNotice({ tone: "error", text: YOUTUBE_ERROR }); return; }
    setBusy(true); setNotice(null);
    try {
      const response = await fetch("/api/player/video/youtube", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: value }) });
      if (!response.ok) { setNotice({ tone: "error", text: await failureMessage(response, "The link could not be saved. Try again.") }); return; }
      const body = await response.json() as { url: string };
      setValue(body.url); setSaved(body.url); setFromGhl(false); setNotice({ tone: "success", text: "YouTube link saved." }); onSaved?.();
    } catch { setNotice({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <section className="video-section fxp-stack" aria-label="YouTube link">
      <FormField label="YouTube link" help={YOUTUBE_HINT} markOptional source={fromGhl ? "from application" : undefined}>
        <Input type="url" inputMode="url" value={value} placeholder="https://www.youtube.com/watch?v=…" maxLength={500} onChange={event => { setValue(event.target.value); setFromGhl(false); }} />
      </FormField>
      {invalid && !url && <Alert tone="warning" title="Unrecognised: paste the link">{YOUTUBE_PREFILL_HINT}</Alert>}
      <div className="fxp-row"><Button type="button" loading={busy} disabled={busy || !value.trim() || value === saved} onClick={() => void save()}>Save link</Button></div>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
    </section>
  );
}
