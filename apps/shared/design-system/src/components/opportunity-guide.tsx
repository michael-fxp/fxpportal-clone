"use client";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";

/**
 * A video file played on the page (portal issue #825). Nothing plays by itself. A file that cannot be loaded never leaves an empty player: `fallback` takes its place (nothing by default).
 * A failure after the video has loaded keeps the player, so the person can carry on.
 */
export function InlineVideo({ src, label, fallback = null, className }: { src: string; label: string; fallback?: ReactNode; className?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const check = (video: HTMLVideoElement | null) => { if (video?.error && video.readyState === 0) setFailedSrc(src); };
  if (failedSrc === src) return <>{fallback}</>;
  // The ref also checks, because the file of a server-rendered player can fail before React listens for the error.
  return <video key={src} ref={check} className={cx("ds-inline-video", className)} src={src} aria-label={label} controls playsInline preload="metadata" onError={event => check(event.currentTarget)} />;
}

export type OpportunityCheck = { label: string; text: string };
/** What a player checks before they request an opportunity (portal issue #825): the title, the team's video when there is one, the checks and a closing note. */
export function OpportunityGuide({ title, checks, note, videoSrc, videoLabel = title, className }: {
  title: string; checks: readonly OpportunityCheck[]; note?: ReactNode; videoSrc?: string | null; videoLabel?: string; className?: string;
}) {
  const id = `opportunity-guide-${useId().replaceAll(":", "")}`;
  return (
    <section className={cx("ds-opportunity-guide", className)} aria-labelledby={id}>
      <h2 id={id} className="ds-opportunity-guide__title">{title}</h2>
      {videoSrc && <InlineVideo src={videoSrc} label={videoLabel} />}
      <dl className="ds-opportunity-guide__checks">
        {checks.map(check => <div key={check.label} className="ds-opportunity-guide__check"><dt>{check.label}</dt><dd>{check.text}</dd></div>)}
      </dl>
      {note && <p className="ds-opportunity-guide__note"><Icon name="info" size={16} /> {note}</p>}
    </section>
  );
}
