"use client";
import { useId, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { flushSync } from "react-dom";
import { Button } from "./button";
import { Icon } from "./icons";
import { cx } from "./utils";

/**
 * A video file played on the page (portal issue #825). It asks the file's host for the video as soon as it shows: use `PressToPlayVideo` where the viewer must choose that. Nothing plays by
 * itself. A file that cannot be loaded, or has no picture this browser can show, never leaves an empty player: `fallback` takes its place (nothing by default). A failure after the video has
 * loaded keeps the player, so the person can carry on. `onLoaded`: the video can be shown.
 */
export function InlineVideo({ src, label, fallback = null, onLoaded, videoRef, className }: { src: string; label: string; fallback?: ReactNode; onLoaded?: () => void; videoRef?: RefObject<HTMLVideoElement | null>; className?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const check = (video: HTMLVideoElement | null) => { if (video?.error && video.readyState === 0) setFailedSrc(src); };
  if (failedSrc === src) return <>{fallback}</>;
  // The ref also checks, because the file of a server-rendered player can fail before React listens for the error.
  return <video key={src} ref={video => { if (videoRef) videoRef.current = video; check(video); }} className={cx("ds-inline-video", className)} src={src} aria-label={label} controls playsInline preload="metadata"
    onError={event => check(event.currentTarget)} onLoadedMetadata={event => (event.currentTarget.videoWidth > 0 ? onLoaded?.() : setFailedSrc(src))} />;
}

/** A button that shows and plays the video. Before the press there is no video element and no request, so the file's host does not learn who opened the page (portal issue #825). */
export function PressToPlayVideo({ src, label, failed }: { src: string; label: string; /** Shown in place of the player when the file cannot be played. */ failed: string }) {
  const [started, setStarted] = useState(false), video = useRef<HTMLVideoElement>(null);
  function play() {
    // In the click itself: Safari lets a video with sound start only from the person's own press.
    flushSync(() => setStarted(true));
    video.current?.focus();
    void video.current?.play()?.catch(() => undefined);
  }
  if (!started) return <Button type="button" variant="secondary" icon="play-circle" aria-label={`Play video: ${label}`} onClick={play}>Play video</Button>;
  return <InlineVideo src={src} label={label} videoRef={video} fallback={<p className="ds-opportunity-guide__failed" role="status">{failed}</p>} />;
}

export type OpportunityCheck = { label: string; text: string };
/** What a player checks before they request an opportunity (portal issue #825): the title, the team's video when there is one, the checks and a closing note. */
export function OpportunityGuide({ title, checks, note, videoSrc, videoLabel = title, videoFailed = "The video could not be played.", className }: {
  title: string; checks: readonly OpportunityCheck[]; note?: ReactNode; videoSrc?: string | null; videoLabel?: string; videoFailed?: string; className?: string;
}) {
  const id = `opportunity-guide-${useId().replaceAll(":", "")}`;
  return (
    <section className={cx("ds-opportunity-guide", className)} aria-labelledby={id}>
      <h2 id={id} className="ds-opportunity-guide__title">{title}</h2>
      {videoSrc && <PressToPlayVideo key={videoSrc} src={videoSrc} label={videoLabel} failed={videoFailed} />}
      <dl className="ds-opportunity-guide__checks">
        {checks.map(check => <div key={check.label} className="ds-opportunity-guide__check"><dt>{check.label}</dt><dd>{check.text}</dd></div>)}
      </dl>
      {note && <p className="ds-opportunity-guide__note"><Icon name="info" size={16} /> {note}</p>}
    </section>
  );
}
