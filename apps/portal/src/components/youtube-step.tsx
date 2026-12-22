"use client";
import { useState } from "react";
import { ActionSteps, Alert, Button, StatusBadge, WaitingCard } from "@fxp/design-system";
import type { ActionStepItem } from "@fxp/design-system";
import { SHORTLIST_SOON_LINE, SHORTLIST_SOON_TITLE, YOUTUBE_EDIT_LABEL, YOUTUBE_STEP_TITLE, YOUTUBE_UPLOADED_LABEL, agreedDueLine, owingText, settleRemainingQuestion, youtubeHowTo } from "@/lib/shortlist";
import type { YoutubeNext } from "@/lib/shortlist";
import type { PlayerDeliverable } from "@/lib/video";
import { DeliveredRows } from "./editor-deliverables";
import { SettleDateCard } from "./settle-date-card";
import { OpenLink } from "./video-boards";
import { YoutubeLinkField } from "./youtube-link-field";

/** Where the player goes once the link is saved: the settle date for a balance (with the amount left), or the Shortlist form's coming-soon card for paid in full. */
function Next({ next, onChanged }: { next: YoutubeNext; onChanged: () => void }) {
  if (next.kind === "shortlist") return <WaitingCard icon="star" title={SHORTLIST_SOON_TITLE} line={SHORTLIST_SOON_LINE} />;
  const { card, owingMinor, currency } = next, owing = owingText(owingMinor, currency);
  // A date already agreed (a split plan's second payment) is shown with what is left, not asked again.
  if (!card.canSet) return card.agreedOn ? <Alert tone="info" title={owing ? `${owing} remaining` : "Balance remaining"}>{agreedDueLine(card.agreedOn)}</Alert> : null;
  return <SettleDateCard card={card} title={card.settleOn ? undefined : settleRemainingQuestion(owingMinor, currency)} onSaved={onChanged} />;
}

/**
 * Issue #701: the step under "You approved this video" (behind `shortlist_v1`: the card sends `youtube` only when it is on and the video is Done). Not uploaded yet: the files to download
 * (the final video and the YouTube Cover), the how-to, then the link and "I've uploaded it". Uploaded: the link, "Uploaded" and Edit link; and what follows by payment (`next`).
 * Saving reloads the video card (`onChanged`), which is where `next` comes from.
 */
export function YoutubeStep({ files, url, prefill, invalid, next, onChanged }: { files: readonly PlayerDeliverable[]; url: string; prefill?: string; invalid?: boolean; next?: YoutubeNext; onChanged: () => void }) {
  const [saved, setSaved] = useState(url), [editing, setEditing] = useState(false);
  const link = saved || url;
  if (link && !editing) {
    return (
      <>
        <section className="video-section fxp-stack" aria-label={YOUTUBE_STEP_TITLE}>
          <h3 className="video-section__title">{YOUTUBE_STEP_TITLE}</h3>
          <p><StatusBadge tone="success" icon="check-circle">{YOUTUBE_UPLOADED_LABEL}</StatusBadge></p>
          <p><OpenLink href={link} label={link} /></p>
          <div className="fxp-row"><Button type="button" variant="secondary" size="small" icon="edit" onClick={() => setEditing(true)}>{YOUTUBE_EDIT_LABEL}</Button></div>
        </section>
        {next && <Next next={next} onChanged={onChanged} />}
      </>
    );
  }
  const field = <YoutubeLinkField url={link} prefill={prefill} invalid={invalid} onCancel={link ? () => setEditing(false) : undefined}
    onSaved={newLink => { setSaved(newLink); setEditing(false); onChanged(); }} />;
  if (editing) return <section className="video-section fxp-stack" aria-label={YOUTUBE_STEP_TITLE}><h3 className="video-section__title">{YOUTUBE_STEP_TITLE}</h3>{field}</section>;
  const hasCover = files.some(file => file.item === "yt_cover");
  const steps: ActionStepItem[] = [
    ...(files.length ? [{ id: "download", title: "Download your files", description: hasCover ? "Your final video and the YouTube Cover." : "Your final video.", children: <DeliveredRows items={files} label="Files for YouTube" statusLabel="Ready" /> }] : []),
    ...youtubeHowTo(hasCover).map(step => ({ id: step.id, title: step.title })),
    { id: "link", title: "Paste the link and confirm", children: field },
  ];
  return (
    <section className="video-section fxp-stack" aria-label={YOUTUBE_STEP_TITLE}>
      <h3 className="video-section__title">{YOUTUBE_STEP_TITLE}</h3>
      <ActionSteps label="Upload your video to YouTube, step by step" steps={steps} />
    </section>
  );
}
