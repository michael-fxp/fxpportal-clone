"use client";
import { useState } from "react";
import { Alert, Button, FormField, Input } from "@fxp/design-system";
import { YOUTUBE_CONFIRM_LABEL, YOUTUBE_ERROR, YOUTUBE_HINT, YOUTUBE_PREFILL_HINT, normalizeYoutubeUrl, youtubeFieldState } from "@/lib/shortlist";
import { failureMessage } from "@/lib/http";
import { SECOND_PAY_HREF } from "@/lib/payment-target";

/**
 * Issue #297, reworked by issue #701: the link of the highlights video the player uploaded to YouTube, and the one button that says so ("I've uploaded it"). The button stays off until the box
 * holds a link `normalizeYoutubeUrl` accepts (watch, shorts, embed or youtu.be); other text shows the message under the box. The server checks the link again and the saved form replaces what was
 * typed. `url` is the saved link while it is being edited (`onCancel` keeps it). The notice sits under the button.
 * Issue #455 PR 4: with no saved link, `prefill` (the application's Youtube Link, already normalised) fills the box, labelled "from application" until edited; it is saved only when the
 * player presses the button. `invalid`: the application had a link that is not a YouTube video link, so the box stays empty with a note.
 */
export function YoutubeLinkField({ url, prefill = "", invalid = false, onSaved, onCancel }: { url: string; prefill?: string; invalid?: boolean; onSaved?: (url: string) => void; onCancel?: () => void }) {
  const [value, setValue] = useState(url || prefill), [busy, setBusy] = useState(false), [fromGhl, setFromGhl] = useState(!url && !!prefill);
  const [notice, setNotice] = useState<string>("");
  const state = youtubeFieldState(value);
  async function save() {
    const link = normalizeYoutubeUrl(value);
    if (!link) return;
    if (link === url) { onSaved?.(url); return; }
    setBusy(true); setNotice("");
    try {
      const response = await fetch("/api/player/video/youtube", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: value }) });
      if (!response.ok) { setNotice(await failureMessage(response, "The link could not be saved. Try again.")); return; }
      const body = await response.json() as { url: string; payment?: boolean };
      // Issue #758: the first save goes on to the second payment; editing a saved link stays here.
      if (body.payment && !url) { window.location.assign(SECOND_PAY_HREF); return; }
      setValue(body.url); setFromGhl(false); onSaved?.(body.url);
    } catch { setNotice("We could not reach the server. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <section className="video-section fxp-stack" aria-label="YouTube link">
      <FormField label="YouTube link" help={YOUTUBE_HINT} required error={state === "invalid" ? YOUTUBE_ERROR : undefined} source={fromGhl ? "from application" : undefined}>
        <Input type="url" inputMode="url" value={value} placeholder="https://www.youtube.com/watch?v=…" maxLength={500} onChange={event => { setValue(event.target.value); setFromGhl(false); setNotice(""); }} />
      </FormField>
      {invalid && !url && <Alert tone="warning" title="Unrecognised: paste the link">{YOUTUBE_PREFILL_HINT}</Alert>}
      <div className="fxp-row">
        <Button type="button" loading={busy} disabled={busy || state !== "valid"} onClick={() => void save()}>{YOUTUBE_CONFIRM_LABEL}</Button>
        {onCancel && <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>}
      </div>
      {notice && <Alert tone="error">{notice}</Alert>}
    </section>
  );
}
