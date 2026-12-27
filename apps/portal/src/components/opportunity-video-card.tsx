"use client";
import { useState } from "react";
import { ActionStack, Alert, Button, FormField, InlineVideo, Input, SectionCard, StatusBadge } from "@fxp/design-system";
import { activityTime } from "@/lib/activity-log";
import { OPPORTUNITY_VIDEO_LABEL, OPPORTUNITY_VIDEO_URL_ERROR, OPPORTUNITY_VIDEO_URL_MAX, opportunityVideoUrl } from "@/lib/opportunity-guide";
import type { OpportunityVideoState } from "@/server/opportunity-video";

/** Issue #825: the link of the video on the player's Opportunities page, for admins (the page and the API check). Saved with PUT /api/settings/opportunity-video.
 * Save opens only once the preview of this exact link has loaded, so a link that does not play never replaces one that does. */
export function OpportunityVideoCard({ initial, sectionValue }: { initial: OpportunityVideoState; sectionValue: string }) {
  const [saved, setSaved] = useState(initial), [link, setLink] = useState(initial.url ?? ""), [busy, setBusy] = useState(false), [loaded, setLoaded] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const playable = opportunityVideoUrl(link), refused = !!link.trim() && !playable, ready = !link.trim() || (playable !== null && loaded === playable);
  async function save() {
    setBusy(true); setNotice(null);
    try {
      const response = await fetch("/api/settings/opportunity-video", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: link }) });
      const data = await response.json().catch(() => ({})) as { video?: OpportunityVideoState; error?: string };
      if (!response.ok || !data.video) { setNotice({ tone: "error", text: response.status < 500 && data.error || "The link could not be saved, so the page is as it was. Try again." }); return; }
      setSaved(data.video); setLink(data.video.url ?? "");
      setNotice({ tone: "success", text: data.video.url ? "Video link saved." : "Video link removed." });
    } catch { setNotice({ tone: "error", text: "We could not reach the server, so the page is as it was. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <SectionCard
      id="settings-opportunity-video"
      value={sectionValue}
      title="Opportunity video"
      badge={saved.url ? <StatusBadge tone="success">SET</StatusBadge> : <StatusBadge tone="neutral">NOT SET</StatusBadge>}
      description="Shows live players how to request an opportunity. Watching is optional."
    >
      <div className="settings-video-links">
        <FormField label="Opportunity video link" help="The link of the video file (MP4 or WebM): https, or a path on the portal. You can save it when its preview has loaded. Leave it empty to show no video." error={refused ? OPPORTUNITY_VIDEO_URL_ERROR : undefined}>
          <Input name="opportunityVideoUrl" className="fxp-figure" inputMode="url" value={link} maxLength={OPPORTUNITY_VIDEO_URL_MAX} placeholder="https://…/request-an-opportunity.mp4" autoComplete="off" onChange={event => { setLink(event.target.value); setNotice(null); }} />
        </FormField>
        {playable && <div style={{ maxWidth: 480 }}><InlineVideo src={playable} label={`${OPPORTUNITY_VIDEO_LABEL}, preview`} onLoaded={() => setLoaded(playable)} fallback={<Alert tone="error">The video did not load, so this link cannot be saved.</Alert>} /></div>}
        {saved.since && <p className="muted" data-testid="opportunity-video-changed">Changed {activityTime(saved.since)}{saved.byName ? ` by ${saved.byName}` : ""}.</p>}
        <ActionStack notice={notice && <Alert tone={notice.tone}>{notice.text}</Alert>}>
          <Button variant="primary" disabled={busy || !ready} onClick={() => void save()}>{busy ? "Saving…" : "Save video link"}</Button>
        </ActionStack>
      </div>
    </SectionCard>
  );
}
